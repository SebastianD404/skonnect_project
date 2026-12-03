"use client";

import dynamic from "next/dynamic";
import KKProfilingFormModal from "@/app/programs/kk-profiling/KKProfilingFormModal";
import KKProfilingApprovedSummaryCard from "@/app/programs/kk-profiling/KKProfilingApprovedSummaryCard";
import KkProfilingEntryButton from "@/app/components/KkProfilingEntryButton";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, ArrowUpRight, CheckCircle2, ClipboardList, Clock3, FileText, History, ShieldCheck, X } from "lucide-react";
import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { KK_MEMBER_AGE_OUT_NOTICE_MESSAGE } from "@/lib/kk-member-archive";

// NUCLEAR OPTION 1: Enforce SSR Disabled for Success Modal
// This ensures Next.js leaves a completely empty hole in HTML during pre-rendering
// The modal physically CANNOT exist until it hydrates on the client browser
const KKProfilingApprovedViewModal = dynamic(
  () => import("@/app/programs/kk-profiling/KKProfilingApprovedViewModal"),
  { ssr: false }
);


type KkProfileRegistration = {
  id: string;
  fullName: string;
  address: string;
  sex: string;
  age: number;
  birthDate: string;
  placeOfBirth?: string | null;
  email: string;
  facebook: string;
  contactNumber: string;
  civilStatus: string;
  youthClassification: string;
  youthAgeGroup: string;
  workStatus: string;
  educationalBackground: string;
  registeredSKVoter: string;
  votedLastSK: string;
  registeredNationalVoter: string;
  attendedKKAssembly: string;
  assemblyTimes?: string | null;
  noAssemblyReason?: string | null;
  idDocumentType?: string | null;
  photoFileUrl?: string | null;
  birthCertificateFileUrl?: string | null;
  idFrontFileUrl?: string | null;
  idBackFileUrl?: string | null;
  idSingleFileUrl?: string | null;
  reviewStatus: string;
  withdrawnAt?: string | null;
  withdrawalReason?: string | null;
  submittedAt?: string | null;
};

type KkProfileStatus = {
  fullName: string;
  email: string;
  contactNumber: string;
  purok: string;
  addressLine: string;
  barangay: string;
  birthDate: string;
  age: number;
  isVerified: boolean;
  status: string;
  archiveNotice: {
    archivedAt: string | null;
    archiveType: "AGED_OUT" | "ADMIN_ARCHIVED";
    reason: string | null;
  } | null;
  reviewNotes: string | null;
  withdrawnAt: string | null;
  withdrawalReason: string | null;
  registrationSubmittedAt: string | null;
  idDocumentType?: string | null;
  photoFileUrl?: string | null;
  birthCertificateFileUrl?: string | null;
  idFrontFileUrl?: string | null;
  idBackFileUrl?: string | null;
  idSingleFileUrl?: string | null;
  registration?: KkProfileRegistration | null;
};

function getStatusBadge(status: string) {
  const normalized = status.toLowerCase();
  if (normalized.includes("aged out")) {
    return { label: "Age limit reached", tone: "amber" };
  }
  if (normalized.includes("rejected")) {
    return { label: "Not approved", tone: "rose" };
  }
  if (normalized.includes("withdrawn")) {
    return { label: "Withdrawn", tone: "slate" };
  }
  if (normalized.includes("approved")) {
    return { label: "Approved", tone: "emerald" };
  }
  if (normalized.includes("pending")) {
    return { label: "Pending verification", tone: "amber" };
  }
  if (normalized.includes("returned")) {
    return { label: status, tone: "amber" };
  }
  if (normalized.includes("resubmitted")) {
    return { label: status, tone: "sky" };
  }
  return { label: status, tone: "slate" };
}

export default function KKProfilingStatusPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<KkProfileStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [noProfile, setNoProfile] = useState(false);
  const [showFormModal, setShowFormModal] = useState(false);
  const [showWithdrawConfirm, setShowWithdrawConfirm] = useState(false);
  const [withdrawalReason, setWithdrawalReason] = useState("");
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const refreshAbortControllerRef = useRef<AbortController | null>(null);
  const foregroundRequestRef = useRef<AbortController | null>(null);
  const refreshIntervalMs = 15000;
  
  // RULE 2: Dedicated Primitive State Hook (Never Derived)
  // This state is ONLY set to true once, and NEVER changes after
  const [showCongratulationModal, setShowCongratulationModal] = useState(false);
  const modalDecisionMadeRef = useRef(false);
  
  // Track if modal has already been dismissed to prevent reopening
  const [hasModalBeenDismissed, setHasModalBeenDismissed] = useState(false);

  // RULE 1: Mounting Guard
  useEffect(() => {
    setIsMounted(true);
    return () => {
      setIsMounted(false);
    };
  }, []);

  // RULE 1: Data Freeze Guard - Prevent rendering until profile invariant is met
  const isProfileDataValid = profile && Object.keys(profile).length > 0;

  const fetchProfile = async ({ background = false } = {}) => {
    if (background && foregroundRequestRef.current) return;

    const controller = new AbortController();
    refreshAbortControllerRef.current?.abort();
    refreshAbortControllerRef.current = controller;
    if (!background) foregroundRequestRef.current = controller;

    if (!background) {
      setLoading(true);
      setError(null);
      setAuthRequired(false);
      setNoProfile(false);
    }

    try {
      const response = await fetch("/api/my/kk-profile", {
        cache: "no-store",
        credentials: "include",
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = await response.json().catch(() => ({}));

        if (!background) {
          if (response.status === 401) {
            setAuthRequired(true);
            setError(body.error || "Please sign in to view your KK Profiling status.");
            setProfile(null);
            return;
          }

          if (response.status === 404) {
            setNoProfile(true);
            setError(null);
            setProfile(null);
            return;
          }

          setError(body.error || "Unable to load KK Profiling status.");
          setProfile(null);
        }

        return;
      }

      const json = await response.json();
      const profileData = json.profile ?? null;
      if (!mountedRef.current) return;
      if (profileData && typeof profileData === "object" && Object.keys(profileData).length > 0) {
        setProfile(profileData);
        setNoProfile(false);
        setError(null);
        setAuthRequired(false);
      } else {
        setProfile(null);
        setNoProfile(true);
        setError(null);
        setAuthRequired(false);
      }
    } catch (fetchError) {
      if (!mountedRef.current) return;
      const msg = fetchError instanceof Error ? fetchError.message : "";
      const isAbort =
        (fetchError instanceof Error && fetchError.name === "AbortError") ||
        /aborted|abort|signal/i.test(msg);
      if (isAbort) {
        // Ignore aborts — they are expected when we refresh or unmount
        return;
      }
      if (!background) {
        setError(msg || "Unable to load KK Profile status.");
        setProfile(null);
      }
    } finally {
      if (
        !background &&
        mountedRef.current &&
        foregroundRequestRef.current === controller
      ) {
        foregroundRequestRef.current = null;
        setLoading(false);
      }
    }
  };

  const mountedRef = useRef(false);

  useEffect(() => {
    let visibleListener: (() => void) | null = null;

    mountedRef.current = true;
    fetchProfile();

    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") {
        fetchProfile({ background: true });
      }
    };

    const intervalId = window.setInterval(() => fetchProfile({ background: true }), refreshIntervalMs);
    visibleListener = () => refreshIfVisible();
    document.addEventListener("visibilitychange", visibleListener);
    window.addEventListener("focus", refreshIfVisible);

    return () => {
      mountedRef.current = false;
      foregroundRequestRef.current = null;
      if (intervalId) {
        window.clearInterval(intervalId);
      }
      if (visibleListener) {
        document.removeEventListener("visibilitychange", visibleListener);
      }
      window.removeEventListener("focus", refreshIfVisible);
      refreshAbortControllerRef.current?.abort();
    };
  }, []);

  const statusBadge = profile
    ? getStatusBadge(profile.archiveNotice?.archiveType === "AGED_OUT" ? "Aged out" : profile.status || "Pending verification")
    : null;
  // NUCLEAR OPTION 2: Strict Type Booleans - Eliminate Falsy Traps
  // Never use loose checks like !user.hasSeenModal or && !hasSeen
  // Require explicit boolean evaluation against true/false only
  const isApprovedStatus =
    profile?.status.toLowerCase().includes("approved") === true &&
    !profile.archiveNotice;
  const normalizedProfileStatus = profile?.status.toLowerCase() ?? "";
  const isAgeOutStatus = profile?.archiveNotice?.archiveType === "AGED_OUT";
  const isArchivedStatus = Boolean(profile?.archiveNotice);
  const isReturnedStatus = normalizedProfileStatus.includes("returned");
  const isRejectedStatus = normalizedProfileStatus.includes("rejected");
  const isWithdrawnStatus = normalizedProfileStatus.includes("withdrawn");
  const canWithdraw =
    Boolean(profile?.registration) &&
    ["pending", "pending verification", "returned", "resubmitted"].includes(normalizedProfileStatus) &&
    !isArchivedStatus;
  const isHistoricalReviewerNotes = /resubmitted|pending/.test(normalizedProfileStatus);
  const hasReviewerNotes = Boolean(profile?.reviewNotes?.trim() && (isReturnedStatus || isRejectedStatus || isHistoricalReviewerNotes));
  const hasValidRegistration = profile?.registration !== null && profile?.registration !== undefined;

  async function withdrawApplication() {
    if (!canWithdraw || isWithdrawing) return;
    setIsWithdrawing(true);
    setWithdrawError(null);
    try {
      const response = await fetch("/api/my/kk-profiling-application", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ withdrawalReason }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.error || "Unable to withdraw your KK Profiling application.");
      }

      const withdrawnAt = body.withdrawnAt || new Date().toISOString();
      const reason = body.withdrawalReason || null;
      setProfile((current) => current
        ? {
            ...current,
            status: "Withdrawn",
            withdrawnAt,
            withdrawalReason: reason,
            registration: current.registration
              ? { ...current.registration, reviewStatus: "Withdrawn", withdrawnAt, withdrawalReason: reason }
              : current.registration,
          }
        : current);
      setShowWithdrawConfirm(false);
      setWithdrawalReason("");
      router.refresh();
    } catch (error) {
      setWithdrawError(error instanceof Error ? error.message : "Unable to withdraw your KK Profiling application.");
    } finally {
      setIsWithdrawing(false);
    }
  }
  
  // NUCLEAR OPTION 3: Strict Modal Visibility Gate
  // Modal should ONLY be visible when ALL conditions are EXPLICITLY true
  const shouldRenderApprovedModal = 
    isApprovedStatus === true &&
    hasValidRegistration === true &&
    showCongratulationModal === true;



  // RULE 2: CONTROLLED MODAL DECISION
  // This effect ONLY runs when data is 100% stable and valid
  // It sets the state ONCE and never changes it again
  useEffect(() => {
    // Early escapes to prevent partial state triggers
    if (isMounted !== true) return;
    if (loading !== false) return;
    if (isProfileDataValid !== true) return;
    if (isApprovedStatus !== true) return;
    if (hasValidRegistration !== true) return;
    if (modalDecisionMadeRef.current === true) return; // Already decided - never run again

    // Check if user already dismissed - use strict boolean check
    const hasUserDismissed = localStorage.getItem("kk-approval-modal-shown-v2") === "true";
    if (hasUserDismissed === false) {
      setShowCongratulationModal(true);
      setHasModalBeenDismissed(false);
      localStorage.setItem("kk-approval-modal-shown-v2", "true");
    } else {
      setHasModalBeenDismissed(true);
    }
    
    // Mark decision as made - NEVER run this effect again
    modalDecisionMadeRef.current = true;
  }, [isMounted, loading, profile, isProfileDataValid, isApprovedStatus, hasValidRegistration]);

  const formattedDate = profile?.registrationSubmittedAt
    ? new Date(profile.registrationSubmittedAt).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : null;

  return (
    <div className="min-h-screen bg-[#F3F7FB] text-slate-900">
      {/* RULE 1: Freeze Rendering Until Data Invariant is Met */}
      {/* If profile data is not valid, show skeleton and never render modals */}
      {!isMounted && (
        <main className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="rounded-[2rem] border border-slate-200 bg-white p-10 text-center text-sm text-slate-600 shadow-sm">
            <div className="animate-pulse space-y-4">
              <div className="h-8 bg-slate-200 rounded w-3/4 mx-auto"></div>
              <div className="h-4 bg-slate-200 rounded w-1/2 mx-auto"></div>
            </div>
          </div>
        </main>
      )}

      {/* Data validation guard */}
      {isMounted && !loading && !isProfileDataValid && !noProfile && !error && !authRequired && (
        <main className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="rounded-[2rem] border border-slate-200 bg-white p-10 text-center text-sm text-slate-600 shadow-sm">
            Loading your KK profiling status...
          </div>
        </main>
      )}

      {/* Only render main content if data is valid and mounted */}
      {isMounted && (isProfileDataValid || noProfile || error || authRequired) && (
        <main className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="mb-8 space-y-4">
            <Link
              href="/applications"
              className="inline-flex w-fit items-center gap-2 rounded-lg border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-semibold text-slate-500 shadow-sm transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Applications</span>
            </Link>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">KK Profiling Status</h1>
              <p className="mt-1 text-sm text-slate-500">
                Monitor your registration review status, verify submitted documents, and track your membership progress.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="rounded-[2rem] border border-slate-200 bg-white p-10 text-center text-sm text-slate-600 shadow-sm">
              Loading your KK profiling status...
            </div>
          ) : noProfile ? (
            <div className="overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-[0_24px_70px_rgba(15,23,42,0.08)]">
              <div className="bg-[linear-gradient(120deg,#0f3d5c_0%,#145b72_58%,#e7f4f1_160%)] px-6 py-8 text-white sm:px-10 sm:py-10">
                <div className="flex max-w-3xl flex-col gap-6">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
                    <FileText className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.3em] text-teal-100">Application center</p>
                    <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Start your KK Profiling application</h2>
                    <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-100 sm:text-base">
                      You do not have an active KK Profiling application yet. Complete the registration once and this page will become your dedicated place to track review progress, documents, and next steps.
                    </p>
                  </div>
                  <div>
                    <KkProfilingEntryButton
                      className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-[#0F3D5C] shadow-lg transition hover:-translate-y-0.5 hover:bg-teal-50"
                    >
                      Complete KK Profiling
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </KkProfilingEntryButton>
                  </div>
                </div>
              </div>

              <div className="px-6 py-8 sm:px-10 sm:py-10">
                <div className="grid gap-8 lg:grid-cols-[1.15fr_0.85fr]">
                  <section aria-labelledby="application-process-heading">
                    <p className="text-xs font-semibold uppercase tracking-[0.3em] text-teal-700">What to expect</p>
                    <h3 id="application-process-heading" className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">A clear path from registration to review</h3>
                    <div className="mt-6 divide-y divide-slate-200 border-y border-slate-200">
                      <div className="flex gap-4 py-5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-50 text-sm font-bold text-teal-800">1</span>
                        <div>
                          <p className="font-semibold text-slate-950">Complete your profile</p>
                          <p className="mt-1 text-sm leading-6 text-slate-600">Enter your personal details and upload the required identification documents.</p>
                        </div>
                      </div>
                      <div className="flex gap-4 py-5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-sm font-bold text-amber-800">2</span>
                        <div>
                          <p className="font-semibold text-slate-950">Staff verification</p>
                          <p className="mt-1 text-sm leading-6 text-slate-600">Barangay Pico staff review your information and documents for completeness.</p>
                        </div>
                      </div>
                      <div className="flex gap-4 py-5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-sm font-bold text-emerald-800">3</span>
                        <div>
                          <p className="font-semibold text-slate-950">Monitor your decision</p>
                          <p className="mt-1 text-sm leading-6 text-slate-600">Return here to see your status, reviewer notes, and any requested updates.</p>
                        </div>
                      </div>
                    </div>
                  </section>

                  <aside className="border-l-0 border-slate-200 lg:border-l lg:pl-8">
                    <p className="text-xs font-semibold uppercase tracking-[0.3em] text-slate-500">Before you begin</p>
                    <div className="mt-4 space-y-4">
                      <div className="flex gap-3">
                        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
                        <p className="text-sm leading-6 text-slate-600">Have a valid ID and Certificate of Residency ready for upload.</p>
                      </div>
                      <div className="flex gap-3">
                        <Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
                        <p className="text-sm leading-6 text-slate-600">The form saves your progress while you work in this browser.</p>
                      </div>
                      <div className="flex gap-3">
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
                        <p className="text-sm leading-6 text-slate-600">After submission, this page becomes your application dashboard.</p>
                      </div>
                    </div>
                  </aside>
                </div>
              </div>
            </div>
          ) : error ? (
            authRequired ? (
              <div className="overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-[0_24px_70px_rgba(15,23,42,0.08)]">
                <div className="bg-[linear-gradient(120deg,#0f3d5c_0%,#145b72_58%,#e7f4f1_160%)] px-6 py-8 text-white sm:px-10 sm:py-10">
                  <div className="max-w-2xl">
                    <p className="text-xs font-semibold uppercase tracking-[0.3em] text-teal-100">Your application center</p>
                    <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Sign in to continue</h2>
                    <p className="mt-4 max-w-xl text-sm leading-7 text-slate-100 sm:text-base">
                      Sign in to view your KK Profiling application, or begin a new application if you are not registered yet.
                    </p>
                    <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                      <Link
                        href="/login?next=%2Fprograms%2Fkk-profiling%2Fstatus"
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-[#0F3D5C] shadow-lg transition hover:-translate-y-0.5 hover:bg-teal-50"
                      >
                        Sign in to view status
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                      <KkProfilingEntryButton
                        className="inline-flex items-center justify-center rounded-xl border border-white/40 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
                      >
                        Begin new application
                      </KkProfilingEntryButton>
                    </div>
                  </div>
                </div>
                <div className="grid gap-4 px-6 py-6 sm:grid-cols-3 sm:px-10">
                  <div className="rounded-2xl bg-slate-50 p-4">
                    <p className="text-sm font-semibold text-slate-950">Track progress</p>
                    <p className="mt-1 text-sm leading-6 text-slate-600">See review updates in one place.</p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 p-4">
                    <p className="text-sm font-semibold text-slate-950">Manage documents</p>
                    <p className="mt-1 text-sm leading-6 text-slate-600">Review submitted identification.</p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 p-4">
                    <p className="text-sm font-semibold text-slate-950">Stay informed</p>
                    <p className="mt-1 text-sm leading-6 text-slate-600">Find notes and next steps quickly.</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-[2rem] border border-amber-200 bg-amber-50 p-8 text-slate-900 shadow-sm">
                <h2 className="text-xl font-semibold">We could not load your status</h2>
                <p className="mt-3 text-sm leading-7 text-slate-700">{error}</p>
                <button
                  type="button"
                  onClick={() => fetchProfile()}
                  className="mt-6 inline-flex items-center justify-center rounded-xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
                >
                  Retry
                </button>
              </div>
            )
          ) : profile ? (
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            {profile.archiveNotice ? (
              <section
                role="status"
                aria-live="polite"
                aria-labelledby="kk-archive-title"
                className={`flex items-start gap-4 rounded-2xl border p-5 shadow-sm sm:p-6 ${
                  isAgeOutStatus
                    ? "border-amber-200 bg-amber-50 text-amber-950"
                    : "border-slate-200 bg-slate-50 text-slate-900"
                }`}
              >
                <span className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                  isAgeOutStatus ? "bg-amber-100 text-amber-700" : "bg-slate-200 text-slate-600"
                }`}>
                  <AlertCircle className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 id="kk-archive-title" className="text-base font-bold">
                    {isAgeOutStatus ? "Your KK profile has been archived" : "Your KK profile is archived"}
                  </h2>
                  <p className={`mt-2 text-sm leading-6 ${isAgeOutStatus ? "text-amber-900" : "text-slate-700"}`}>
                    {isAgeOutStatus
                      ? KK_MEMBER_AGE_OUT_NOTICE_MESSAGE
                      : `Your KK profile was archived by Barangay Pico SK officials.${profile.archiveNotice.reason ? ` Reason: ${profile.archiveNotice.reason}.` : ""} For questions or reactivation requests, contact the Barangay Pico SK Office.`}
                  </p>
                  {profile.archiveNotice.archivedAt ? (
                    <p className={`mt-3 text-xs font-medium ${isAgeOutStatus ? "text-amber-800" : "text-slate-500"}`}>
                      Archived on {new Date(profile.archiveNotice.archivedAt).toLocaleDateString(undefined, {
                        year: "numeric",
                        month: "long",
                        day: "numeric",
                      })}
                    </p>
                  ) : null}
                </div>
              </section>
            ) : null}
              <section className="w-full overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-[0_24px_70px_rgba(15,23,42,0.08)]">
                <div className="bg-[linear-gradient(120deg,#0f3d5c_0%,#145b72_58%,#e7f4f1_160%)] px-6 py-8 text-white sm:px-10">
                  <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.3em] text-teal-100">Application overview</p>
                      <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
                        {isAgeOutStatus ? "Age limit reached" : profile.status}
                      </h2>
                      <p className="mt-2 text-sm text-slate-100">
                        {isArchivedStatus
                          ? "Your KK youth profile is archived. See the notice below for details."
                          : "Your KK Profiling application is being tracked here."}
                      </p>
                    </div>
                    <span className={`inline-flex w-fit items-center rounded-full px-4 py-2 text-sm font-semibold ${
                      statusBadge?.tone === "emerald" ? "bg-emerald-100 text-emerald-900" :
                      statusBadge?.tone === "rose" ? "bg-rose-100 text-rose-900" :
                      statusBadge?.tone === "amber" ? "bg-amber-100 text-amber-900" :
                      statusBadge?.tone === "sky" ? "bg-sky-100 text-sky-900" : "bg-white/15 text-white ring-1 ring-white/25"
                    }`}>
                      {statusBadge?.label}
                    </span>
                  </div>
                </div>
                <div className="grid gap-5 border-b border-slate-200 px-6 py-6 sm:grid-cols-3 sm:px-10">
                  <div><p className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-400">Applicant</p><p className="mt-2 font-semibold text-slate-950">{profile.fullName}</p></div>
                  <div><p className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-400">Submitted</p><p className="mt-2 font-semibold text-slate-950">{formattedDate ?? "Unknown"}</p></div>
                  <div><p className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-400">Next step</p><p className="mt-2 font-semibold text-slate-950">{isAgeOutStatus ? "Read the age-limit update" : isArchivedStatus ? "Review the archive notice" : isApprovedStatus ? "Access your benefits" : isRejectedStatus ? "Review the decision" : "Await staff review"}</p></div>
                </div>
                <div className="grid gap-4 px-6 py-5 sm:grid-cols-3 sm:px-10">
                  {["Application submitted", "Staff verification", "Decision and update"].map((step, index) => {
                    const complete = isApprovedStatus || isRejectedStatus || isWithdrawnStatus || isArchivedStatus || index === 0;
                    const active = !isApprovedStatus && !isRejectedStatus && !isWithdrawnStatus && !isArchivedStatus && index === 1;
                    return <div key={step} className="flex items-center gap-3" aria-current={active ? "step" : undefined}><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${complete ? "bg-teal-700 text-white" : active ? "bg-teal-50 text-teal-700 ring-2 ring-teal-200" : "bg-slate-100 text-slate-400"}`}>{complete ? "✓" : active ? <span className="flex items-center gap-0.5" aria-label="In progress"><i className="h-1.5 w-1.5 rounded-full bg-teal-600 animate-pulse" /><i className="h-1.5 w-1.5 rounded-full bg-teal-600 animate-pulse [animation-delay:150ms]" /><i className="h-1.5 w-1.5 rounded-full bg-teal-600 animate-pulse [animation-delay:300ms]" /></span> : index + 1}</span><span className={`text-sm font-medium ${complete ? "text-slate-900" : active ? "text-teal-800" : "text-slate-400"}`}>{step}{active ? <span className="ml-2 text-xs font-normal text-slate-500">In progress</span> : null}</span></div>;
                  })}
                </div>
              </section>

              {isWithdrawnStatus ? (
                <section role="status" className="rounded-2xl border border-slate-200 bg-slate-100/80 p-5 text-slate-700">
                  <h2 className="text-sm font-bold text-slate-800">KK Profiling application withdrawn</h2>
                  <p className="mt-1 text-sm">
                    Withdrawn on {profile.withdrawnAt
                      ? new Date(profile.withdrawnAt).toLocaleString()
                      : "a date not recorded"}.
                  </p>
                  {profile.withdrawalReason ? (
                    <p className="mt-2 text-sm">Reason: {profile.withdrawalReason}</p>
                  ) : null}
                </section>
              ) : null}

              {canWithdraw ? (
                <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Need to cancel this submission?</h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Withdraw it to remove the application from the active review queue. The audit record will be retained.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setWithdrawError(null);
                      setShowWithdrawConfirm(true);
                    }}
                    className="inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                  >
                    Withdraw application
                  </button>
                </section>
              ) : null}

              <div className="flex w-full flex-col gap-6">
                <section className="w-full rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
                  {profile?.registration && !isApprovedStatus && !isRejectedStatus && !isWithdrawnStatus && !isArchivedStatus ? (
                    <div className="mb-6 flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-4">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
                          <ClipboardList className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-slate-900">KK Profiling form</p>
                          <p className="mt-1 text-sm leading-6 text-slate-600">
                            {isHistoricalReviewerNotes
                              ? "View your submitted registration details."
                              : "Review and update your registration details when information needs correction."}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowFormModal(true)}
                        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
                      >
                        {isReturnedStatus ? "Update / Resubmit" : "View form"}
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}

                  <div>
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h3 className="text-lg font-semibold tracking-tight text-slate-900">Verification Documents</h3>
                        <p className="mt-1 text-sm leading-relaxed text-slate-500">
                          Review the official identification and residency documents submitted for this application.
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1 rounded-md bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-700">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        {[profile.photoFileUrl, profile.birthCertificateFileUrl, profile.idFrontFileUrl, profile.idBackFileUrl, profile.idSingleFileUrl].filter(Boolean).length} files
                      </div>
                    </div>
                    <div className="mt-5 w-full divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200">
                      {[
                        ["2x2 ID Picture", profile.photoFileUrl, "ID picture", "Image document"],
                        ["Birth Certificate", profile.birthCertificateFileUrl, "Foundational identity", "PDF or image"],
                        ["Front of ID", profile.idFrontFileUrl, "Primary Credential", "JPG document"],
                        ["Back of ID", profile.idBackFileUrl, "Secondary Credential", "JPG document"],
                        ["Certificate of Residency", profile.idSingleFileUrl, "Proof of Address", "PDF document"],
                      ].map(([title, url, subtitle, metadata], index) => url ? (
                        <div key={title} className="group flex w-full flex-col gap-4 bg-white p-4 transition-colors hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="relative ml-1 shrink-0">
                              <img src={url} alt={`${title} preview`} className="h-12 w-12 rounded-xl border border-slate-200 object-cover" />
                              <span className="absolute -left-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-[10px] font-bold text-white ring-2 ring-white">
                                {index + 1}
                              </span>
                            </div>
                            <div className="min-w-0">
                              <h4 className="truncate text-sm font-semibold text-slate-900">{title}</h4>
                              <div className="mt-1 flex flex-wrap items-center gap-2">
                                <span className="text-xs text-slate-500">{subtitle}</span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                                  {metadata}
                                </span>
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center justify-end">
                            <a
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                            >
                              View file
                              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                            </a>
                          </div>
                        </div>
                      ) : null)}
                      {!profile.photoFileUrl && !profile.birthCertificateFileUrl && !profile.idFrontFileUrl && !profile.idBackFileUrl && !profile.idSingleFileUrl ? (
                        <p className="w-full bg-slate-50 p-4 text-sm text-slate-600">
                          No uploaded ID documents are stored for this registration.
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {hasReviewerNotes ? (
                    <section className="mt-6 border-t border-slate-100 pt-6">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">Reviewer notes</p>
                          <p className="mt-2 text-sm text-slate-600">
                            {isRejectedStatus
                              ? "This application was not approved. Review the staff's reason below; contact Barangay Pico staff if you need clarification."
                              : isHistoricalReviewerNotes
                              ? "Previous feedback from staff (addressed in your resubmission)."
                              : "Feedback from Barangay Pico staff for your KK Profiling submission."}
                          </p>
                        </div>
                        {isRejectedStatus ? (
                          <span className="inline-flex shrink-0 items-center rounded-full bg-rose-100 px-3 py-1 text-xs font-bold tracking-wide text-rose-700">
                            NOT APPROVED
                          </span>
                        ) : isReturnedStatus ? (
                          <span className="inline-flex shrink-0 items-center rounded-full bg-amber-100 px-3 py-1 text-xs font-bold tracking-wide text-amber-700">
                            ACTION REQUIRED
                          </span>
                        ) : (
                          <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-bold tracking-wide text-slate-500">
                            PREVIOUS FEEDBACK
                          </span>
                        )}
                      </div>
                      <div
                        className={`mt-3 flex items-start gap-3 rounded-lg border p-4 text-sm ${
                          isRejectedStatus
                            ? "border-rose-200 bg-rose-50 text-rose-900"
                            : isReturnedStatus
                            ? "border-amber-200 bg-amber-50 text-amber-900"
                            : "border-slate-200 bg-slate-50 text-slate-500"
                        }`}
                      >
                        {isRejectedStatus ? (
                          <X className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
                        ) : isReturnedStatus ? (
                          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
                        ) : (
                          <History className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
                        )}
                        <p className="font-medium leading-7">{profile.reviewNotes}</p>
                      </div>
                    </section>
                  ) : null}

                  {isApprovedStatus === true ? (
                    <div className="mt-6 border-t border-slate-100 pt-6">
                      <h4 className="mb-4 text-xs font-bold uppercase tracking-wider text-slate-400">What Happens Next?</h4>
                      <div className="space-y-3 text-sm text-slate-600">
                        <div className="flex items-start gap-2">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
                          <span>You&apos;re now a registered member of our KK Profiling community.</span>
                        </div>
                        <div className="flex items-start gap-2">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
                          <span>You can now access member-only programs and benefits.</span>
                        </div>
                        <div className="flex items-start gap-2">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
                          <span>Keep this application safe for your records.</span>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </section>

                {isApprovedStatus === true ? (
                  <KKProfilingApprovedSummaryCard
                    fullName={profile.fullName}
                    email={profile.email}
                    contactNumber={profile.contactNumber}
                    age={profile.age}
                    submittedDate={profile.registrationSubmittedAt ?? undefined}
                    onViewApplication={() => {
                      setShowCongratulationModal(true);
                    }}
                  />
                ) : null}
              </div>
            </div>
          ) : null}
        </main>
      )}

      {profile?.registration && !isApprovedStatus && !isRejectedStatus && !isWithdrawnStatus && !isArchivedStatus ? (
        <KKProfilingFormModal
          isOpen={showFormModal}
          registration={profile.registration}
          onClose={() => setShowFormModal(false)}
          onSaved={(updated) => {
            setProfile((current) =>
              current
                ? {
                    ...current,
                    status: updated.reviewStatus ?? current.status,
                    registration: {
                      ...current.registration,
                      ...updated,
                    },
                  }
                : current
            );
          }}
        />
      ) : null}

      {showWithdrawConfirm ? (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/55 px-4 py-6 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="kk-withdraw-title"
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="kk-withdraw-title" className="text-lg font-bold text-slate-900">
                  Withdraw KK Profiling application?
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Your submission will leave the active review queue, but its audit record will remain with Barangay Pico.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowWithdrawConfirm(false)}
                disabled={isWithdrawing}
                className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 disabled:opacity-50"
                aria-label="Close withdrawal confirmation"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <label htmlFor="kk-withdrawal-reason" className="mt-5 block text-sm font-semibold text-slate-800">
              Reason (optional)
            </label>
            <textarea
              id="kk-withdrawal-reason"
              rows={3}
              maxLength={500}
              value={withdrawalReason}
              onChange={(event) => setWithdrawalReason(event.target.value)}
              disabled={isWithdrawing}
              className="mt-2 w-full resize-y rounded-xl border border-slate-300 p-3 text-sm text-slate-900 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200 disabled:bg-slate-50"
            />
            {withdrawError ? (
              <p role="alert" className="mt-3 text-sm text-rose-700">{withdrawError}</p>
            ) : null}
            <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowWithdrawConfirm(false)}
                disabled={isWithdrawing}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Keep application
              </button>
              <button
                type="button"
                onClick={() => void withdrawApplication()}
                disabled={isWithdrawing}
                className="rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-wait disabled:opacity-60"
              >
                {isWithdrawing ? "Withdrawing..." : "Confirm withdrawal"}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {/* NUCLEAR OPTION 4: Kill CSS Transition Initialization */}
      {/* Wrap approved modal in hardcoded inline utility style class to prevent transitions */}
      {/* This component is dynamically imported with ssr: false */}
      {shouldRenderApprovedModal === true && (
        <div className={shouldRenderApprovedModal === true ? "block" : "hidden"}>
          <KKProfilingApprovedViewModal
            isOpen={shouldRenderApprovedModal === true}
            registration={profile!.registration!}
            onClose={() => {
              setShowCongratulationModal(false);
              setHasModalBeenDismissed(true);
            }}
            approvalDate={profile.registrationSubmittedAt ?? undefined}
          />
        </div>
      )}

    </div>
  );
}
