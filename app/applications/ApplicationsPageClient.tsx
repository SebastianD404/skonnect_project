"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, CircleDashed, Clock3, ArrowRight, FileCheck2, TriangleAlert } from "lucide-react";
import { useAuth } from "@/app/components/AuthProvider";
import KkProfilingEntryButton from "@/app/components/KkProfilingEntryButton";
import {
  getKkProfilingApplicationCardStatus,
  type KkProfilingApplicationCardStatus,
} from "@/lib/kk-profiling-application-status";
import type { PastGranteeReapplicationState } from "@/lib/past-grantee-reapplication";

type ApplicationRecord = {
  id: string;
  isResolved: boolean;
  response: string | null;
  reviewStatus: string | null;
};

function isReturnedStatus(status: string | null | undefined) {
  const normalized = status?.trim().toUpperCase().replace(/[\s-]+/g, "_");
  return normalized === "RETURNED" ||
    normalized === "RETURNED_FOR_EDIT" ||
    normalized === "RETURNED_FOR_EDITS" ||
    normalized === "NEEDS_REVISION" ||
    normalized === "RESUBMISSION_REQUIRED" ||
    normalized === "NEEDS_RESUBMISSION";
}

type ApplicationCardStatus = {
  label: string;
  tone: "emerald" | "amber" | "cyan" | "rose" | "slate" | "physicalCtc";
  actionLabel?: string;
  actionHref?: string;
};

const notStartedStatus: ApplicationCardStatus = { label: "Not started", tone: "slate" };

function getStatusTone(label: string): ApplicationCardStatus["tone"] {
  const normalized = label.toLowerCase();
  if (normalized.includes("approved") || normalized.includes("complete")) return "emerald";
  if (normalized.includes("return") || normalized.includes("action") || normalized.includes("reject")) return "rose";
  if (normalized.includes("pending") || normalized.includes("review") || normalized.includes("resubmit") || normalized.includes("pre-qual")) return "amber";
  return "slate";
}

function StatusIndicator({ status }: { status: ApplicationCardStatus }) {
  if (status.tone === "physicalCtc") {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-amber-200/90 bg-amber-50/90 px-3.5 py-1.5 text-xs font-semibold text-amber-800">
        <FileCheck2 className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
        {status.label}
      </span>
    );
  }

  const Icon = status.tone === "emerald"
    ? CheckCircle2
    : status.tone === "amber"
    ? Clock3
    : status.tone === "cyan"
    ? CheckCircle2
    : status.tone === "rose"
    ? AlertCircle
    : CircleDashed;
  const colorClass = status.tone === "emerald"
    ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
    : status.tone === "amber"
    ? "bg-amber-50 text-amber-800 ring-amber-200"
    : status.tone === "cyan"
    ? "bg-cyan-50 text-cyan-800 ring-cyan-200"
    : status.tone === "rose"
    ? "bg-rose-50 text-rose-800 ring-rose-200"
    : "bg-slate-100 text-slate-700 ring-slate-200";

  return (
    <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-inset ${colorClass}`}>
      <Icon className="h-4 w-4" aria-hidden="true" />
      {status.label}
    </span>
  );
}

export default function ApplicationsPage({
  initialReapplicationState,
}: {
  initialReapplicationState: PastGranteeReapplicationState | null;
}) {
  const { user } = useAuth();
  const [kkStatus, setKkStatus] = useState<KkProfilingApplicationCardStatus | null>(null);
  const [kkReviewStatus, setKkReviewStatus] = useState<string | null>(null);
  const [kkReviewNotes, setKkReviewNotes] = useState<string | null>(null);
  const [skeapApplication, setSkeapApplication] = useState<ApplicationRecord | null>(null);
  const [skeapStatus, setSkeapStatus] = useState<ApplicationCardStatus | null>(null);

  useEffect(() => {
    let active = true;

    async function loadStatuses() {
      const [kkResult, skeapResult] = await Promise.allSettled([
        fetch("/api/my/kk-profiling-application", { cache: "no-store" }),
        fetch("/api/my/inquiries?skeapOnly=1", { cache: "no-store" }),
      ]);

      if (!active) return;

      if (kkResult.status === "fulfilled" && kkResult.value.ok) {
        const data = await kkResult.value.json();
        setKkReviewStatus(typeof data.reviewStatus === "string" ? data.reviewStatus : null);
        setKkReviewNotes(typeof data.reviewNotes === "string" ? data.reviewNotes : null);
        setKkStatus(getKkProfilingApplicationCardStatus(
          typeof data.reviewStatus === "string" ? data.reviewStatus : null,
          data.isProfileVerified === true,
        ));
      } else if (
        kkResult.status === "fulfilled" &&
        (kkResult.value.status === 401 || kkResult.value.status === 404)
      ) {
        setKkReviewStatus(null);
        setKkReviewNotes(null);
        setKkStatus(getKkProfilingApplicationCardStatus(null, false));
      } else {
        setKkStatus({
          ...getKkProfilingApplicationCardStatus("Unable to Load Status", false),
          actionLabel: "View Status",
        });
      }

      if (skeapResult.status === "fulfilled" && skeapResult.value.ok) {
        const data = await skeapResult.value.json();
        const latest = (data.inquiries ?? [])[0] as ApplicationRecord | undefined;
        if (latest) {
          const normalizedStatus = latest.reviewStatus?.trim().toUpperCase().replace(/[\s-]+/g, "_");
          const isForPhysicalCtc =
            normalizedStatus === "FOR_PHYSICAL_CTC" || normalizedStatus === "PRE_QUALIFIED";
          const label = isForPhysicalCtc
            ? "For Physical CTC · Present Originals at Barangay Hall"
            : latest.reviewStatus || (latest.isResolved ? "Completed" : latest.response ? "Update available" : "Pending review");
          setSkeapApplication(latest);
          setSkeapStatus({
            label,
            tone: isForPhysicalCtc ? "physicalCtc" : getStatusTone(label),
          });
        } else {
          setSkeapStatus(notStartedStatus);
        }
      } else {
        setSkeapStatus({ label: "Unable to Load Status", tone: "slate" });
      }
    }

    void loadStatuses();
    return () => {
      active = false;
    };
  }, []);

  const isApprovedSkeapApplication =
    skeapApplication?.reviewStatus?.trim().toUpperCase() === "APPROVED";
  const isActiveGrantee =
    user?.role === "GRANTEE" &&
    (user.skeapStatus === "ACTIVE" || user.skeapStatus === "PROBATIONARY");
  const isHistoricalGranteeApplication =
    user?.role === "YOUTH" &&
    isApprovedSkeapApplication;
  const hasReturnedKkProfiling = isReturnedStatus(kkReviewStatus);
  const hasReturnedSkeapApplication = isReturnedStatus(skeapApplication?.reviewStatus);

  return (
    <main className="min-h-screen bg-[#F3F7FB] px-4 py-12 text-slate-900 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 border-b border-slate-200 pb-7">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[#0F3D5C]">Application center</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">Applications</h1>
          <p className="mt-3 max-w-2xl text-base leading-7 text-slate-600">
            Review the applications you submitted and check their latest status.
          </p>
        </header>

        {hasReturnedKkProfiling || hasReturnedSkeapApplication ? (
          <aside
            role="alert"
            className="mb-8 rounded-2xl border border-amber-300 bg-amber-50 p-5 shadow-sm sm:p-6"
          >
            <div className="flex items-start gap-3">
              <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-bold text-amber-950">Review &amp; resubmit an application</h2>
                {hasReturnedKkProfiling ? (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-white/80 p-4">
                    <p className="text-sm font-semibold text-slate-900">KK Profiling was returned for updates.</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                      {kkReviewNotes?.trim() || "Please review your KK Profiling application and update the requested information."}
                    </p>
                    <Link
                      href="/programs/kk-profiling/status"
                      className="mt-3 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#071D2D] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#071D2D] focus-visible:ring-offset-2"
                    >
                      Review &amp; Resubmit <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                ) : null}
                {hasReturnedSkeapApplication && skeapApplication ? (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-white/80 p-4">
                    <p className="text-sm font-semibold text-slate-900">Your SKEAP application was returned for updates.</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                      {skeapApplication.response?.trim() || "Please review your SKEAP application and update the requested information."}
                    </p>
                    <Link
                      href={`/applications/${skeapApplication.id}`}
                      className="mt-3 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#071D2D] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#071D2D] focus-visible:ring-offset-2"
                    >
                      Review &amp; Resubmit <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                ) : null}
              </div>
            </div>
          </aside>
        ) : null}

        {initialReapplicationState?.isEligiblePastGrantee &&
        initialReapplicationState.isApplicationOpen ? (
          <aside className="mb-8 flex flex-col gap-5 rounded-2xl border border-cyan-100 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-800">
                SKEAP applications are open
              </p>
              <h2 className="mt-2 text-xl font-semibold text-slate-950">
                You can apply again for {initialReapplicationState.openTerm ?? "the open term"}.
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                A new SKEAP application period is open — submit a fresh application to reapply.
              </p>
            </div>
            <Link
              href="/programs/skeap"
              className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0F3D5C] px-5 py-3 font-semibold text-white transition-colors hover:bg-[#0D2E47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D5C] focus-visible:ring-offset-2"
            >
              Reapply for SKEAP <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </aside>
        ) : null}

        <section aria-label="Your applications" className="grid gap-5 md:grid-cols-2">
          <article className="group relative flex min-h-72 flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all duration-300 ease-in-out hover:-translate-y-1 hover:border-slate-300 hover:shadow-xl sm:p-8">
            <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-slate-900 via-cyan-700 to-cyan-600 opacity-90 transition-opacity duration-300 group-hover:opacity-100" aria-hidden="true" />
            <div className="pt-1">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700">Youth registration</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">KK Profiling</h2>
            </div>
            <p className="mt-4 flex-1 text-sm leading-6 text-slate-600">
              Track your youth registration review, submitted documents, and any next steps.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-5">
              <div aria-live="polite">
                {kkStatus ? <StatusIndicator status={kkStatus} /> : <span className="text-sm text-slate-500">Checking status...</span>}
              </div>
              {kkStatus?.actionHref === "/programs/kk-profiling" ? (
                <KkProfilingEntryButton
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0F3D5C] px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-300 hover:bg-[#0D2E47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D5C] focus-visible:ring-offset-2 group-hover:bg-[#0D2E47]"
                >
                  <span>{kkStatus.actionLabel}</span>
                  <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
                </KkProfilingEntryButton>
              ) : (
                <Link
                  href={kkStatus?.actionHref ?? "/programs/kk-profiling/status"}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0F3D5C] px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-300 hover:bg-[#0D2E47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D5C] focus-visible:ring-offset-2 group-hover:bg-[#0D2E47]"
                >
                  <span>{kkStatus?.actionLabel ?? "View Status"}</span>
                  <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              )}
            </div>
          </article>

          <article className="group relative flex min-h-72 flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all duration-300 ease-in-out hover:-translate-y-1 hover:border-slate-300 hover:shadow-xl sm:p-8">
            <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-slate-900 via-cyan-700 to-cyan-600 opacity-90 transition-opacity duration-300 group-hover:opacity-100" aria-hidden="true" />
            <div className="pt-1">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-800">Scholarship program</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">SKEAP</h2>
            </div>
            <p className="mt-4 flex-1 text-sm leading-6 text-slate-600">
              {isActiveGrantee
                ? "Review the SKEAP application you submitted and its approval record."
                : "Apply for scholarship support or follow up on an application you have already submitted."}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-5">
              <div aria-live="polite">
                {isActiveGrantee ? (
                  <StatusIndicator status={{ label: "Active Grantee", tone: "emerald" }} />
                ) : isHistoricalGranteeApplication ? (
                  <StatusIndicator status={{ label: "Past Grantee", tone: "slate" }} />
                ) : skeapStatus ? (
                  <StatusIndicator status={skeapStatus} />
                ) : (
                  <span className="text-sm text-slate-500">Checking status...</span>
                )}
              </div>
              <Link
                href={
                  skeapApplication
                    ? isActiveGrantee && isApprovedSkeapApplication
                      ? `/applications/${skeapApplication.id}/history`
                      : isHistoricalGranteeApplication
                      ? "/programs/skeap/history"
                      : `/applications/${skeapApplication.id}`
                    : "/programs/skeap-scholarship"
                }
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F3D5C] px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-300 hover:bg-[#0D2E47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D5C] focus-visible:ring-offset-2 group-hover:bg-[#0D2E47]"
              >
                <span>
                  {skeapApplication
                    ? isActiveGrantee && isApprovedSkeapApplication
                      ? "View Application"
                      : isHistoricalGranteeApplication
                      ? "View History"
                      : "View Application"
                    : "Apply Now"}
                </span>
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
              </Link>
            </div>
          </article>
        </section>

      </div>
    </main>
  );
}