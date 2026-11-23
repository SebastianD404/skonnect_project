import type { Metadata } from "next";
import "./globals.css";
import { AppProviders } from "./components/AppProviders";
import {
  createClient,
  isAuthSessionMissingError,
  isAuthRetryableFetchError,
  isRefreshTokenMissingError,
} from "@/lib/supabase/server";
import { ensureProfile } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { reconcileApprovedSkeapGrantee } from "@/lib/reconcile-approved-skeap-grantee";

export const metadata: Metadata = {
  title: "SKonnect — SK Barangay Pico Youth Services",
  description:
    "Scholarship tracking, event registration, and a multilingual helpdesk for the youth of Barangay Pico, La Trinidad, Benguet.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const initialAuthUser = await getInitialAuthUser();

  return (
    <html lang="en" suppressHydrationWarning data-scroll-behavior="smooth">
      <body className="font-sans antialiased">
        <AppProviders initialUser={initialAuthUser}>{children}</AppProviders>
      </body>
    </html>
  );
}

async function getInitialAuthUser() {
  const supabase = await createClient();
  let sessionResult: Awaited<ReturnType<typeof supabase.auth.getSession>>;
  try {
    sessionResult = await supabase.auth.getSession();
  } catch (error) {
    if (isAuthRetryableFetchError(error)) {
      console.warn("Supabase auth is temporarily unreachable; the client will retry loading the session.");
      return undefined;
    }
    throw error;
  }
  const {
    data: { session },
    error: sessionError,
  } = sessionResult;

  if (sessionError) {
    if (isAuthRetryableFetchError(sessionError)) {
      console.warn("Supabase auth is temporarily unreachable; the client will retry loading the session.");
      return undefined;
    }
    if (isRefreshTokenMissingError(sessionError)) {
      return null;
    }
    throw sessionError;
  }

  if (!session) {
    return null;
  }

  let authUser;
  try {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error) {
      throw error;
    }

    authUser = user;
  } catch (error) {
    if (isAuthSessionMissingError(error) || isRefreshTokenMissingError(error)) {
      return null;
    }
    if (isAuthRetryableFetchError(error)) {
      console.warn("Supabase auth is temporarily unreachable; the client will retry loading the session.");
      return undefined;
    }

    throw error;
  }

  if (!authUser) return null;

  const profile = await ensureProfile(authUser);
  if (!profile) {
    return null;
  }

  const isApprovedGrantee = await reconcileApprovedSkeapGrantee(profile.id, profile.role);
  const userMetadata =
    authUser.user_metadata && typeof authUser.user_metadata === "object"
      ? authUser.user_metadata as Record<string, unknown>
      : {};
  const metadataAvatar =
    typeof userMetadata.avatar_url === "string"
      ? userMetadata.avatar_url
      : typeof userMetadata.avatarUrl === "string"
        ? userMetadata.avatarUrl
        : undefined;
  const avatarPath = profile.avatarUrl || metadataAvatar;
  const [grantee, latestKkPhoto] = await Promise.all([
    prisma.grantee.findUnique({
      where: { userId: profile.id },
      select: { status: true },
    }),
    avatarPath
      ? Promise.resolve(null)
      : prisma.profilingRegistration.findFirst({
          where: { userId: profile.id, photoFileUrl: { not: null } },
          orderBy: { submittedAt: "desc" },
          select: { photoFileUrl: true },
        }),
  ]);
  const avatarSource = avatarPath || latestKkPhoto?.photoFileUrl || undefined;
  let avatarUrl = avatarSource;

  if (
    avatarSource &&
    !avatarSource.startsWith("/api/private-documents/") &&
    !avatarSource.startsWith("http://") &&
    !avatarSource.startsWith("https://")
  ) {
    const signed = await supabase.storage
      .from("avatars")
      .createSignedUrl(avatarSource, 60 * 60 * 24 * 7);
    avatarUrl = signed.data?.signedUrl || avatarSource;
  }

  return {
    id: profile.id,
    fullName: profile.fullName,
    email: profile.email,
    avatarUrl,
    role: isApprovedGrantee ? "GRANTEE" : profile.role,
    kkStatus: profile.kkStatus,
    skeapStatus: grantee?.status ?? null,
  };
}