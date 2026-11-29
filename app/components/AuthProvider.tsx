"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createBrowserClient } from "@/lib/supabase/browser";
import FloatingFeedback from "./FloatingFeedback";

export type AuthUser = {
  id?: string;
  fullName?: string;
  email?: string;
  avatarUrl?: string | null;
  role?: "YOUTH" | "GRANTEE" | "SK_OFFICIAL" | "SUPER_ADMIN";
  kkStatus?: string;
  skeapStatus?: "ACTIVE" | "PROBATIONARY" | "GRADUATED" | "REMOVED" | "REVOKED" | "REJECTED" | null;
};

type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
};

function areAuthUsersEqual(first: AuthUser | null, second: AuthUser) {
  return first !== null &&
    first.id === second.id &&
    first.fullName === second.fullName &&
    first.email === second.email &&
    first.avatarUrl === second.avatarUrl &&
    first.role === second.role &&
    first.kkStatus === second.kkStatus &&
    first.skeapStatus === second.skeapStatus;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  initialUser,
}: {
  children: React.ReactNode;
  initialUser?: AuthUser | null;
}) {
  const [user, setUser] = useState<AuthUser | null>(initialUser ?? null);
  const [loading, setLoading] = useState(initialUser === undefined);
  const [revocationNotice, setRevocationNotice] = useState<string | null>(null);
  const [supabase] = useState(() => createBrowserClient());
  const router = useRouter();
  const pathname = usePathname();
  const hasLoadedRef = useRef(initialUser !== undefined);
  const refreshRequestRef = useRef(0);
  const previousPathnameRef = useRef(pathname);
  const currentUserRef = useRef<AuthUser | null>(initialUser ?? null);
  const currentPathnameRef = useRef(pathname);

  useEffect(() => {
    currentPathnameRef.current = pathname;
  }, [pathname]);

  const refresh = useCallback(async (showLoading = false, preserveAvatar = true) => {
    const requestId = ++refreshRequestRef.current;
    if (!hasLoadedRef.current || showLoading) {
      setLoading(true);
    }

    try {
      const response = await fetch("/api/session", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Failed to refresh the authenticated profile (${response.status}).`);
      }
      const data = await response.json();
      const profile = data?.user ?? null;

      if (requestId !== refreshRequestRef.current) return;

      if (profile) {
        const previousUser = currentUserRef.current;
        const previousAvatar = previousUser?.avatarUrl;
        const nextProfile = previousUser?.id === profile.id &&
          preserveAvatar &&
          !profile.avatarUrl &&
          previousAvatar
          ? { ...profile, avatarUrl: previousAvatar }
          : profile;
        currentUserRef.current = nextProfile;
        if (!areAuthUsersEqual(previousUser, nextProfile)) {
          setUser(nextProfile);
        }
        const wasJustRevoked =
          previousUser?.role === "GRANTEE" &&
          nextProfile.role === "YOUTH" &&
          nextProfile.skeapStatus === "REVOKED";

        if (wasJustRevoked) {
          setRevocationNotice(
            "Your SKEAP scholarship has been discontinued. Your account is now on the Youth Dashboard. To request a review, visit the SK Office at Barangay Pico Hall."
          );
        }

        if (
          nextProfile.skeapStatus === "REMOVED" ||
          nextProfile.skeapStatus === "REVOKED" ||
          nextProfile.skeapStatus === "GRADUATED"
        ) {
          if (currentPathnameRef.current.startsWith("/grantee-dashboard")) {
            router.replace(nextProfile.role === "YOUTH" ? "/youth/dashboard" : "/");
          }
        } else if (
          previousUser?.role === "YOUTH" &&
          nextProfile.role === "GRANTEE" &&
          !currentPathnameRef.current.startsWith("/grantee-dashboard")
        ) {
          router.replace("/grantee-dashboard");
        } else if (
          previousUser?.role === "GRANTEE" &&
          nextProfile.role === "YOUTH" &&
          currentPathnameRef.current.startsWith("/grantee-dashboard")
        ) {
          router.replace("/youth/dashboard");
        }
      } else {
        currentUserRef.current = null;
        setUser(null);
      }
    } catch (error) {
      if (requestId === refreshRequestRef.current) {
        console.error("Failed to refresh the authenticated profile:", error);
      }
    } finally {
      if (requestId === refreshRequestRef.current) {
        hasLoadedRef.current = true;
        setLoading(false);
      }
    }
  }, [router]);

  useEffect(() => {
    if (!user?.id || pathname.startsWith("/grantee-dashboard")) return;

    const refreshVisibleSession = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };
    const intervalId = window.setInterval(refreshVisibleSession, 10_000);
    document.addEventListener("visibilitychange", refreshVisibleSession);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", refreshVisibleSession);
    };
  }, [pathname, refresh, user?.id]);

  useEffect(() => {
    const initialRefresh = window.setTimeout(() => {
      if (!hasLoadedRef.current) {
        void refresh();
      }
    }, 0);

    const handleProfileUpdate = (event: Event) => {
      const detail = event instanceof CustomEvent
        ? event.detail as { avatarUrl?: string | null } | undefined
        : undefined;
      const avatarWasUpdated = Boolean(
        detail && Object.prototype.hasOwnProperty.call(detail, "avatarUrl"),
      );
      void refresh(false, !avatarWasUpdated);
    };
    window.addEventListener("skonnect-profile-updated", handleProfileUpdate);
    return () => {
      window.clearTimeout(initialRefresh);
      window.removeEventListener("skonnect-profile-updated", handleProfileUpdate);
    };
  }, [refresh]);

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") {
        return;
      }

      if (event === "SIGNED_OUT") {
        currentUserRef.current = null;
        setUser(null);
      }
      router.refresh();
      void refresh();
    });

    return () => subscription.unsubscribe();
  }, [refresh, router, supabase]);

  useEffect(() => {
    const previousPathname = previousPathnameRef.current;
    previousPathnameRef.current = pathname;

    if (previousPathname === "/login" && pathname !== "/login") {
      void refresh(true);
      router.refresh();
    }
  }, [pathname, refresh, router]);

  const value = useMemo(() => ({ user, loading, refresh }), [user, loading, refresh]);
  return (
    <AuthContext.Provider value={value}>
      {children}
      {revocationNotice ? (
        <FloatingFeedback
          message={revocationNotice}
          type="warning"
          onDismiss={() => setRevocationNotice(null)}
        />
      ) : null}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
