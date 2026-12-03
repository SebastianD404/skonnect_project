"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/components/AuthProvider";
import KkProfilingStatusModal from "@/app/components/KkProfilingStatusModal";
import { createBrowserClient } from "@/lib/supabase/browser";
import {
  getKkProfilingApplicationStage,
  type KkProfilingApplicationStage,
} from "@/lib/kk-profiling-application-status";

export type KkProfilingEntryApplicationState = {
  userId: string;
  hasApplication: boolean;
  reviewStatus: string | null;
  submittedAt: string | null;
  reviewNotes: string | null;
  isProfileVerified: boolean;
};

type Props = {
  initialApplicationState?: KkProfilingEntryApplicationState | null;
  onError?: (message: string) => void;
};

type EntryOptions = {
  onUnauthenticated?: () => void;
  registrationHref?: string;
};

export function useKkProfilingEntry({
  initialApplicationState,
  onError,
}: Props = {}) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [modalApplication, setModalApplication] =
    useState<KkProfilingEntryApplicationState | null>(null);
  const [modalStage, setModalStage] =
    useState<Exclude<KkProfilingApplicationStage, "none">>("in_progress");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleEntry = async ({
    onUnauthenticated,
    registrationHref = "/programs/kk-profiling",
  }: EntryOptions = {}) => {
    if (authLoading) return;
    setErrorMessage(null);

    try {
      const {
        data: { session },
        error,
      } = await createBrowserClient().auth.getSession();
      if (error) throw error;

      if (!session) {
        if (onUnauthenticated) onUnauthenticated();
        else router.push(registrationHref);
        return;
      }

      const currentUserId = user?.id ?? session.user.id;
      let application = initialApplicationState?.userId === currentUserId
        ? initialApplicationState
        : null;

      if (!application) {
        const response = await fetch("/api/my/kk-profiling-application", {
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(`Failed to check KK Profiling application status (${response.status}).`);
        }
        const data = await response.json();
        application = {
          userId: currentUserId,
          hasApplication: data.hasApplication === true,
          reviewStatus: typeof data.reviewStatus === "string" ? data.reviewStatus : null,
          submittedAt: typeof data.submittedAt === "string" ? data.submittedAt : null,
          reviewNotes: typeof data.reviewNotes === "string" ? data.reviewNotes : null,
          isProfileVerified: data.isProfileVerified === true,
        };
      }

      const stage = getKkProfilingApplicationStage(
        application.reviewStatus,
        application.isProfileVerified,
      );
      if (stage === "none") {
        router.push(registrationHref);
        return;
      }

      setModalStage(stage);
      setModalApplication(application);
    } catch (error) {
      console.error("Unable to verify KK Profiling application status:", error);
      const message = "We couldn't verify your application status. Please try again.";
      setErrorMessage(message);
      onError?.(message);
    }
  };

  const handleApplyForSkeap = async () => {
    try {
      const response = await fetch("/api/skeap/applications", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Failed to check SKEAP application status (${response.status}).`);
      }
      const data = await response.json();
      router.push(
        data.hasCurrentApplication === true
          ? "/programs/skeap/history"
          : "/programs/skeap/apply",
      );
    } catch (error) {
      console.error("Unable to verify SKEAP application status:", error);
      const message = "We couldn't verify your SKEAP application status. Please try again.";
      setErrorMessage(message);
      onError?.(message);
    }
  };

  const statusModal = modalApplication ? (
    <KkProfilingStatusModal
      open
      stage={modalStage}
      status={modalApplication.reviewStatus}
      submittedAt={modalApplication.submittedAt}
      reviewNotes={modalApplication.reviewNotes}
      onClose={() => setModalApplication(null)}
      onMonitorStatus={() => router.push("/programs/kk-profiling/status")}
      onReviewAndEdit={() => router.push("/programs/kk-profiling")}
      onApplyForSkeap={() => void handleApplyForSkeap()}
    />
  ) : null;

  return { handleEntry, statusModal, errorMessage };
}
