"use client";

import { AlertCircle, ClipboardCheck, X } from "lucide-react";
import { useEffect } from "react";
import type { KkProfilingApplicationStage } from "@/lib/kk-profiling-application-status";

type Props = {
  open: boolean;
  stage: Exclude<KkProfilingApplicationStage, "none">;
  status: string | null;
  submittedAt: string | null;
  reviewNotes: string | null;
  onClose: () => void;
  onMonitorStatus: () => void;
  onReviewAndEdit: () => void;
  onApplyForSkeap: () => void;
};

function getStatusBadge(status: string | null, stage: KkProfilingApplicationStage) {
  if (stage === "approved") {
    return {
      label: "KK Profiling Approved",
      className: "border-emerald-200 bg-emerald-50 text-emerald-800",
    };
  }
  if (stage === "returned") {
    return {
      label: "Action Required: Edits Requested",
      className: "border-amber-200 bg-amber-50 text-amber-800",
    };
  }

  const normalized = status?.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  if (
    normalized === "PRE_QUALIFIED" ||
    normalized === "FOR_PHYSICAL_VERIFICATION" ||
    normalized === "AWAITING_PHYSICAL_VERIFICATION"
  ) {
    return {
      label: "For Physical Verification",
      className: "border-amber-200 bg-amber-50 text-amber-800",
    };
  }
  return {
    label: "Under Admin Review",
    className: "border-sky-200 bg-sky-50 text-sky-800",
  };
}

export default function KkProfilingStatusModal({
  open,
  stage,
  status,
  submittedAt,
  reviewNotes,
  onClose,
  onMonitorStatus,
  onReviewAndEdit,
  onApplyForSkeap,
}: Props) {
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const badge = getStatusBadge(status, stage);
  const submissionDate = submittedAt
    ? new Date(submittedAt).toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : null;

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close application status dialog"
        className="absolute inset-0 cursor-default bg-slate-950/60 backdrop-blur-sm"
        onClick={onClose}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="kk-profiling-status-title"
        aria-describedby="kk-profiling-status-description"
        className="relative w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-8"
      >
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B192C]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className={`mb-5 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${badge.className}`}>
          {stage === "returned"
            ? <AlertCircle className="h-4 w-4" aria-hidden="true" />
            : <ClipboardCheck className="h-4 w-4" aria-hidden="true" />}
          {badge.label}
        </div>
        <h2
          id="kk-profiling-status-title"
          className="pr-8 text-xl font-bold tracking-tight text-[#0B192C] sm:text-2xl"
        >
          {stage === "approved"
            ? "KK Profiling Application Approved"
            : "KK Profiling Application Already Submitted"}
        </h2>
        <p
          id="kk-profiling-status-description"
          className="mt-4 text-sm leading-6 text-slate-600"
        >
          {stage === "approved"
            ? "Your Katipunan ng Kabataan (KK) profiling application has been approved. View your official status or continue to the SKEAP scholarship application."
            : stage === "returned"
            ? "The Barangay Pico SK administrators requested edits to your Katipunan ng Kabataan (KK) profiling application. Please review the requested changes before resubmitting."
            : "Your Katipunan ng Kabataan (KK) profiling application is currently being processed by the Barangay Pico SK administrators. You do not need to submit another form while screening is in progress."}
        </p>
        {submissionDate ? (
          <p className="mt-3 text-sm font-medium text-slate-500">
            Submitted on {submissionDate}
          </p>
        ) : null}
        {stage === "returned" && reviewNotes ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-900">
              Administrator remarks
            </p>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-amber-900">
              {reviewNotes}
            </p>
          </div>
        ) : null}

        {stage === "returned" ? (
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={onReviewAndEdit}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[#0B192C] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#132844] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B192C] focus-visible:ring-offset-2"
            >
              Review &amp; Update Application
            </button>
            <button
              type="button"
              onClick={onMonitorStatus}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
            >
              Monitor Status
            </button>
          </div>
        ) : stage === "approved" ? (
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={onMonitorStatus}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
            >
              View Official Status
            </button>
            <button
              type="button"
              onClick={onApplyForSkeap}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[#0B192C] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#132844] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B192C] focus-visible:ring-offset-2"
            >
              Apply for SKEAP Scholarship
            </button>
          </div>
        ) : (
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={onMonitorStatus}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[#0B192C] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#132844] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B192C] focus-visible:ring-offset-2"
            >
              Monitor Application Status →
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
            >
              Close
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
