"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import FloatingFeedback from "@/app/components/FloatingFeedback";
import { useAuth } from "@/app/components/AuthProvider";
import { Avatar } from "@/components/ui/Avatar";
import { getAvatarSessionStorageKey } from "@/lib/avatar-url";
import {
  GRANTEE_PLACEHOLDER_SCHOOL,
  GRANTEE_PLACEHOLDER_YEAR_LEVEL,
} from "@/lib/grantee-profile";

type ProfileSettingsFormProps = {
  fullName: string;
  email: string;
  role: string;
  phoneNumber: string | null;
  school: string;
  yearLevel: string;
  course: string;
  needsGranteeProfile: boolean;
  emailConfirmation?: string;
  emailConfirmationReason?: string;
  pendingEmail?: string | null;
};

function looksLikeEmail(value: string) {
  return value.includes("@");
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function dispatchProfileUpdate(
  fullName: string,
  email: string,
  phoneNumber = "",
  avatarUrl?: string | null
) {
  window.dispatchEvent(new CustomEvent("skonnect-profile-updated", {
    detail: {
      fullName,
      email,
      phoneNumber,
      ...(avatarUrl !== undefined ? { avatarUrl } : {}),
    },
  }));
}

function toDisplayName(name: string, email: string) {
  const cleanName = name.trim();
  if (cleanName && !looksLikeEmail(cleanName)) {
    return cleanName;
  }

  const localPart = email.split("@")[0]?.trim();
  if (!localPart) {
    return "Your account";
  }

  return localPart
    .replace(/[._-]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function ProfileSettingsForm({
  fullName,
  email,
  role,
  phoneNumber,
  school,
  yearLevel,
  course,
  needsGranteeProfile,
  emailConfirmation,
  emailConfirmationReason,
  pendingEmail,
}: ProfileSettingsFormProps) {
  const router = useRouter();
  const { user: authUser } = useAuth();
  const [state, setState] = useState<{ error?: string; message?: string } | null>(
    emailConfirmation === "success"
      ? { message: "Your email was confirmed successfully." }
      : emailConfirmation === "error"
        ? { error: emailConfirmationReason === "otp_expired" ? "This confirmation link has expired or was already used. Submit the email change again to receive a new link." : "We could not confirm this email link. Submit the email change again to receive a new link." }
        : null
  );
  const [isPending, setIsPending] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(authUser?.avatarUrl ?? null);
  const [fallbackAvatarUrl, setFallbackAvatarUrl] = useState<string | null>(null);
  const [formData, setFormData] = useState(() => ({
    fullName: toDisplayName(fullName, email),
    email,
    phoneNumber: phoneNumber ?? "",
    school: school === GRANTEE_PLACEHOLDER_SCHOOL ? "" : school,
    yearLevel: yearLevel === GRANTEE_PLACEHOLDER_YEAR_LEVEL ? "" : yearLevel,
    course,
  }));

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    });

    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const userId = authUser?.id;
    const avatarCacheKey = userId ? getAvatarSessionStorageKey(userId) : null;
    let active = true;

    (async () => {
      try {
        const res = await fetch("/api/session", { cache: "no-store" });
        if (!res.ok) return;
        const body = await res.json();
        const serverUser = body.user;
        if (!active || !serverUser || (userId && serverUser.id !== userId)) return;
        const fallback = serverUser.profilePhotoFallbackUrl ?? null;
        const serverAvatar = serverUser.avatarUrl || fallback || null;
        const cachedAvatar = avatarCacheKey
          ? window.sessionStorage.getItem(avatarCacheKey)
          : null;
        const avatar = serverAvatar || cachedAvatar || null;
        setFallbackAvatarUrl(fallback);
        setAvatarPreview(avatar);
        if (avatarCacheKey && serverAvatar) {
          window.sessionStorage.setItem(avatarCacheKey, serverAvatar);
        }
      } catch {}
    })();

    localStorage.setItem("skonnect-profile-name", toDisplayName(fullName, email));
    localStorage.setItem("skonnect-profile-email", email);

    if (phoneNumber) {
      localStorage.setItem("skonnect-profile-phone", phoneNumber);
    }

    window.dispatchEvent(new Event("skonnect-profile-updated"));
    return () => {
      active = false;
    };
  }, [authUser?.id, email, fullName, phoneNumber]);

  useEffect(() => {
    if (state?.message) {
      localStorage.setItem("skonnect-profile-name", toDisplayName(formData.fullName, formData.email));
      localStorage.setItem("skonnect-profile-email", formData.email);

      if (formData.phoneNumber.trim()) {
        localStorage.setItem("skonnect-profile-phone", formData.phoneNumber.trim());
      } else {
        localStorage.removeItem("skonnect-profile-phone");
      }

      dispatchProfileUpdate(formData.fullName, formData.email, formData.phoneNumber);
      router.refresh();
    }
  }, [state?.message, formData, router]);

  async function handleAvatarUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    const input = event.currentTarget;

    if (!file) {
      return;
    }

    const form = new FormData();
    form.append("avatar", file);
    setIsUploadingAvatar(true);
    setState(null);

    try {
      const response = await fetch("/api/avatar", { method: "POST", body: form });
      const body = await response.json() as { avatarUrl?: string | null; error?: string };
      if (!response.ok || !body.avatarUrl) {
        throw new Error(body.error || "Unable to upload your profile picture.");
      }

      setAvatarPreview(body.avatarUrl);
      if (authUser?.id) {
        try {
          window.sessionStorage.setItem(getAvatarSessionStorageKey(authUser.id), body.avatarUrl);
        } catch {}
      }
      dispatchProfileUpdate(formData.fullName, formData.email, formData.phoneNumber, body.avatarUrl);
    } catch (error) {
      console.error("Unable to upload profile picture:", error);
      setState({ error: "We could not upload your profile picture. Please try again." });
    } finally {
      setIsUploadingAvatar(false);
      input.value = "";
    }
  }

  async function clearAvatar() {
    try {
      const response = await fetch("/api/avatar", { method: "DELETE" });
      if (!response.ok) {
        throw new Error("Unable to remove the saved profile picture.");
      }

      if (authUser?.id) {
        try {
          const cacheKey = getAvatarSessionStorageKey(authUser.id);
          if (fallbackAvatarUrl) window.sessionStorage.setItem(cacheKey, fallbackAvatarUrl);
          else window.sessionStorage.removeItem(cacheKey);
        } catch {}
      }
      setAvatarPreview(fallbackAvatarUrl);
      dispatchProfileUpdate(formData.fullName, formData.email, formData.phoneNumber, fallbackAvatarUrl);
    } catch (error) {
      console.error("Unable to remove profile picture:", error);
      setState({ error: "We could not remove your profile picture. Please try again." });
    }
  }

  function handleEmailChange(value: string) {
    setFormData((current) => ({ ...current, email: value }));
    dispatchProfileUpdate(formData.fullName, value, formData.phoneNumber);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState(null);

    const submittedForm = {
      ...formData,
      fullName: formData.fullName.trim(),
      email: formData.email.trim().toLowerCase(),
      phoneNumber: formData.phoneNumber.trim(),
      school: formData.school.trim(),
      yearLevel: formData.yearLevel.trim(),
      course: formData.course.trim(),
    };

    if (!isValidEmail(submittedForm.email)) {
      setState({ error: "Please enter a valid email address." });
      return;
    }

    setIsPending(true);
    try {
      console.log("Submitting new email:", submittedForm.email);
      const response = await fetch("/api/grantee/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: submittedForm.fullName,
          email: submittedForm.email,
          phoneNumber: submittedForm.phoneNumber,
          school: submittedForm.school,
          yearLevel: submittedForm.yearLevel,
          course: submittedForm.course,
        }),
      });
      const result = (await response.json()) as { error?: string; message?: string };
      setState(response.ok ? result : { error: result.error || "We could not update your profile. Please try again." });
    } catch {
      setState({ error: "We could not reach the profile service. Please try again." });
    } finally {
      setIsPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-1 flex-col">
      <div className="grid flex-1 grid-cols-1 items-start gap-8 p-6 lg:grid-cols-2 lg:gap-12">
      <section className="flex flex-col">
        <p className="mb-6 text-[10px] font-bold uppercase tracking-wider text-slate-400">Preview</p>
        <div className="flex flex-col items-center gap-4 text-center">
          <Avatar
            src={avatarPreview}
            alt={formData.fullName}
            size={112}
            className="border border-slate-200"
            isUploading={isUploadingAvatar}
          />

          <div>
            <p className="text-xl font-bold text-[#0F3D5C]">{formData.fullName}</p>
            <p className="mt-1 text-sm text-slate-500">{formData.email}</p>
            <p className="mt-1 text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">{role}</p>
          </div>

          <label className="inline-flex cursor-pointer items-center justify-center rounded-xl bg-[#0F3D5C] px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90">
            Upload profile picture
            <input type="file" accept="image/*" className="hidden" disabled={isUploadingAvatar} onChange={handleAvatarUpload} />
          </label>

          <button
            type="button"
            onClick={clearAvatar}
            disabled={isUploadingAvatar}
            className="text-sm font-semibold text-slate-500 transition hover:text-[#0F3D5C] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Remove profile picture
          </button>
          <p className="max-w-sm text-xs leading-5 text-slate-500">
            Your profile picture is securely saved in the database and synced across your account.
          </p>
        </div>
      </section>

      <section className="flex flex-col">
        <p className="mb-6 text-[10px] font-bold uppercase tracking-wider text-slate-400">Personal details</p>

        <div className="space-y-5">
          {pendingEmail ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="status">
              An email change to {pendingEmail} is currently pending. Please check your inbox.
            </div>
          ) : null}

          {role === "GRANTEE" && needsGranteeProfile ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
              Complete your grantee profile to unlock document submissions.
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="fullName" className="block text-sm font-medium text-slate-700 mb-2">Full name</label>
              <input
                id="fullName"
                name="fullName"
                value={formData.fullName}
                onChange={(event) => setFormData((current) => ({ ...current, fullName: event.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none transition focus:border-[#0F3D5C] focus:ring-2 focus:ring-[#0F3D5C]/10"
              />
            </div>
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-700 mb-2">Email</label>
              <input
                id="email"
                name="email"
                type="email"
                value={formData.email}
                onChange={(event) => handleEmailChange(event.target.value)}
                autoComplete="email"
                required
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none transition focus:border-[#0F3D5C] focus:ring-2 focus:ring-[#0F3D5C]/10"
              />
              {formData.email.trim() && !isValidEmail(formData.email) ? (
                <p className="mt-2 text-xs text-red-600" role="alert">
                  {state?.error === "Please enter a valid email address." ? state.error : "Enter a valid email address."}
                </p>
              ) : null}
            </div>
            <div>
              <label htmlFor="phoneNumber" className="block text-sm font-medium text-slate-700 mb-2">Phone number</label>
              <input
                id="phoneNumber"
                name="phoneNumber"
                type="tel"
                value={formData.phoneNumber}
                onChange={(event) => setFormData((current) => ({ ...current, phoneNumber: event.target.value }))}
                placeholder="Enter your phone number"
                required
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none transition focus:border-[#0F3D5C] focus:ring-2 focus:ring-[#0F3D5C]/10"
              />
            </div>
          </div>

          {role === "GRANTEE" ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="course" className="block text-sm font-medium text-slate-700 mb-2">Course</label>
                <input
                  id="course"
                  name="course"
                  value={formData.course}
                  onChange={(event) => setFormData((current) => ({ ...current, course: event.target.value }))}
                  placeholder="e.g. BS Information Technology"
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none transition focus:border-[#0F3D5C] focus:ring-2 focus:ring-[#0F3D5C]/10"
                />
              </div>
              <div>
                <label htmlFor="yearLevel" className="block text-sm font-medium text-slate-700 mb-2">Year level</label>
                <input
                  id="yearLevel"
                  name="yearLevel"
                  value={formData.yearLevel}
                  onChange={(event) => setFormData((current) => ({ ...current, yearLevel: event.target.value }))}
                  placeholder="e.g. 1st Year"
                  required
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none transition focus:border-[#0F3D5C] focus:ring-2 focus:ring-[#0F3D5C]/10"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="school" className="block text-sm font-medium text-slate-700 mb-2">School</label>
                <input
                  id="school"
                  name="school"
                  value={formData.school}
                  onChange={(event) => setFormData((current) => ({ ...current, school: event.target.value }))}
                  placeholder="Enter your school"
                  required
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none transition focus:border-[#0F3D5C] focus:ring-2 focus:ring-[#0F3D5C]/10"
                />
              </div>
            </div>
          ) : null}

        </div>
      </section>
      </div>
      <div className="mt-auto flex items-center justify-end border-t border-slate-100 px-6 pb-6 pt-4">
        <button
          type="submit"
          disabled={isPending}
          className="h-9 cursor-pointer rounded-lg bg-slate-900 px-5 text-xs font-bold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70"
        >
          {isPending ? "Saving..." : "Save changes"}
        </button>
      </div>
      {state?.error && state.error !== "Please enter a valid email address." ? (
        <p role="alert" className="px-6 text-sm font-medium text-rose-600">{state.error}</p>
      ) : null}
      {state?.message ? (
        <FloatingFeedback message={state.message} type="success" onDismiss={() => setState(null)} />
      ) : null}
    </form>
  );
}