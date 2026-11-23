"use server";

import { prisma } from "@/lib/prisma";
import { refreshSystemUsersAdminView } from "@/lib/application-admin-view-refresh";
import { refreshActiveGranteesMV } from "@/lib/active-grantees-mv";
import { createClient } from "@/lib/supabase/server";
import { ensureProfile } from "@/lib/auth";
import { getEmailAppBaseUrl } from "@/lib/app-url";
import {
  GRANTEE_PLACEHOLDER_SCHOOL,
  GRANTEE_PLACEHOLDER_YEAR_LEVEL,
} from "@/lib/grantee-profile";
import { getSkeapCapacitySnapshot, lockSkeapCapacity } from "@/lib/skeap-capacity";

const db = prisma;

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function normalizeEmail(value: string) {
  return value.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").trim().toLowerCase();
}

export type ProfileState = {
  error?: string;
  message?: string;
} | null;

export async function updateProfileName(
  _prevState: ProfileState,
  formData: FormData
): Promise<ProfileState> {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const phoneNumber = String(formData.get("phoneNumber") ?? "").trim();
  const school = String(formData.get("school") ?? "").trim();
  const yearLevel = String(formData.get("yearLevel") ?? "").trim();
  const course = String(formData.get("course") ?? "").trim();
  const currentPassword = String(formData.get("currentPassword") ?? "");
  const newPassword = String(formData.get("newPassword") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!fullName || !email || !phoneNumber) {
    return { error: "Your name, email, and phone number are required." };
  }

  if (!isValidEmail(email)) {
    return { error: "Please enter a valid email address." };
  }

  if (newPassword || confirmPassword || currentPassword) {
    if (!currentPassword || !newPassword || !confirmPassword) {
      return { error: "Enter your current password and both new password fields." };
    }
    if (!strongPassword(newPassword)) {
      return { error: "New password must be at least 8 characters with uppercase, lowercase, and number." };
    }
    if (newPassword !== confirmPassword) {
      return { error: "New passwords do not match." };
    }
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (!user) {
    return {
      error: authError?.message
        ? `Authentication failed: ${authError.message}`
        : "You must be logged in to update your profile.",
    };
  }

  const profile = await ensureProfile(user);

  if (!profile) {
    return { error: "We could not find your SKonnect profile." };
  }

  const latestSkeapApplication = profile.role === "GRANTEE" && course
    ? await db.skeapApplication.findFirst({
        where: { userId: profile.id },
        orderBy: { submittedAt: "desc" },
        select: { id: true },
      })
    : null;

  if (profile.role === "GRANTEE" && course && !latestSkeapApplication) {
    return { error: "We could not find a SKEAP application to update your course." };
  }

  const sessionEmail = normalizeEmail(user.email ?? profile.email);

  let emailChangeRequested = false;

  if (sessionEmail !== email) {
    const emailOwner = await db.user.findFirst({
      where: {
        email: { equals: email, mode: "insensitive" },
        NOT: { id: profile.id },
      },
      select: { id: true },
    });

    if (emailOwner) {
      return { error: "That email address is already linked to another account." };
    }
  }

  if (profile.role === "GRANTEE") {
    const existingGrantee = await db.grantee.findUnique({
      where: { userId: profile.id },
      select: { id: true },
    });
    if (!existingGrantee && (await getSkeapCapacitySnapshot(db, profile.id)).isFull) {
      return {
        error: "All SKEAP slots are occupied and this account has no grant record. Contact an SK official to reconcile the account.",
      };
    }
  }

  if (newPassword) {
    const { error: verifyPasswordError } = await supabase.auth.signInWithPassword({
      email: profile.email,
      password: currentPassword,
    });

    if (verifyPasswordError) {
      return { error: "Your current password is incorrect." };
    }
  }

  if (sessionEmail !== email) {
    console.log("Submitting new email:", email);
    const { error: authUpdateError } = await supabase.auth.updateUser(
      { email },
      { emailRedirectTo: `${getEmailAppBaseUrl()}/auth/callback?next=${encodeURIComponent("/profile")}` }
    );

    if (authUpdateError) {
      if (authUpdateError.message.toLowerCase().includes("already") || authUpdateError.message.toLowerCase().includes("exists")) {
        return { error: "This email is already in use." };
      }
      return { error: `We could not update your login email: ${authUpdateError.message}` };
    }

    emailChangeRequested = true;
  }

  if (newPassword) {
    const { error: passwordUpdateError } = await supabase.auth.updateUser({ password: newPassword });
    if (passwordUpdateError) {
      return { error: `We could not update your password: ${passwordUpdateError.message}` };
    }
  }

  if (profile.role === "GRANTEE" && (!school || !yearLevel)) {
    return { error: "School and year level are required for grantee profiles." };
  }

  try {
    const savedEmail = emailChangeRequested ? profile.email : email;
    await db.$transaction(async (tx) => {
      if (profile.role === "GRANTEE") {
        await lockSkeapCapacity(tx);
        const capacity = await getSkeapCapacitySnapshot(tx, profile.id);
        const existingGrantee = await tx.grantee.findUnique({
          where: { userId: profile.id },
          select: { id: true },
        });
        if (!existingGrantee && capacity.isFull) {
          throw new Error("SKEAP_CAPACITY_FULL");
        }
      }

      await tx.user.update({
        where: { id: profile.id },
        data: {
          fullName,
          email: savedEmail,
          phoneNumber,
        },
      });
      await tx.skeapApplication.updateMany({
        where: { userId: profile.id },
        data: {
          applicantName: fullName,
          emailAddress: savedEmail,
          contactNumber: phoneNumber,
        },
      });

      if (latestSkeapApplication) {
        await tx.skeapApplication.update({
          where: { id: latestSkeapApplication.id },
          data: { currentCourse: course },
        });
      }

      if (profile.role === "GRANTEE") {
        await tx.grantee.upsert({
          where: { userId: profile.id },
          create: {
            userId: profile.id,
            school: school || GRANTEE_PLACEHOLDER_SCHOOL,
            yearLevel: yearLevel || GRANTEE_PLACEHOLDER_YEAR_LEVEL,
            status: "ACTIVE",
          },
          update: {
            school,
            yearLevel,
          },
        });
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message === "SKEAP_CAPACITY_FULL") {
      return {
        error: "All SKEAP slots are occupied and this account has no grant record. Contact an SK official to reconcile the account.",
      };
    }
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      return { error: "That email address is already linked to another account." };
    }
    console.error("Failed to synchronize profile and SKEAP applicant records:", error);
    return { error: "We could not update your profile and application records. Please try again." };
  }

  await refreshSystemUsersAdminView();
  if (profile.role === "GRANTEE") {
    try {
      await refreshActiveGranteesMV();
    } catch (error) {
      console.error("Profile was updated, but the active grantee view could not be refreshed:", error);
      return { error: "Your profile was updated, but the active grantee list could not be refreshed." };
    }
  }

  // Cookie refresh is best-effort: the profile and credentials are already saved.
  // The next request will re-authenticate from the updated Supabase user record.
  if (sessionEmail !== email || newPassword) {
    try {
      const { error: refreshError } = await supabase.auth.refreshSession();
      if (refreshError) {
        console.warn("Profile saved, but session refresh returned an error:", refreshError.message);
      }
    } catch (error) {
      console.warn("Profile saved, but session refresh was unavailable:", error);
    }
  }

  return {
    message: emailChangeRequested
      ? "Confirmation email sent. Confirm the new address to finish updating your login email."
      : newPassword
      ? "Your profile and password have been successfully updated."
      : "Your profile was updated.",
  };
}

function strongPassword(value: string) {
  return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(value);
}

export async function changePassword(
  _prevState: ProfileState,
  formData: FormData
): Promise<ProfileState> {
  const currentPassword = String(formData.get("currentPassword") ?? "");
  const newPassword = String(formData.get("newPassword") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!currentPassword || !newPassword || !confirmPassword) {
    return { error: "All password fields are required." };
  }

  if (!strongPassword(newPassword)) {
    return { error: "New password must be at least 8 characters with uppercase, lowercase, and number." };
  }

  if (newPassword !== confirmPassword) {
    return { error: "New passwords do not match." };
  }

  if (currentPassword === newPassword) {
    return { error: "Your new password must be different from your current password." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "You must be logged in to change your password." };
  }

  const profile = await ensureProfile(user);

  if (!profile) {
    return { error: "We could not find your SKonnect profile." };
  }

  const { error: verifyError } = await supabase.auth.signInWithPassword({
    email: profile.email,
    password: currentPassword,
  });

  if (verifyError) {
    return { error: "Current password is incorrect." };
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (updateError) {
    return { error: updateError.message };
  }

  const { error: refreshError } = await supabase.auth.signInWithPassword({
    email: profile.email,
    password: newPassword,
  });

  if (refreshError) {
    return { error: `Password updated, but the session refresh failed: ${refreshError.message}` };
  }

  return { message: "Your password was updated." };
}