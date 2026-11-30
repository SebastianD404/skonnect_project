"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, Clock3 } from "lucide-react";

function formatRemainingTime(milliseconds: number) {
  if (milliseconds <= 0) return "Deadline passed";
  const totalMinutes = Math.ceil(milliseconds / 60_000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export default function GranteeComplianceWarning({
  deadlineAt,
  formattedDeadline,
  complianceProbationDays,
  initialNowAt,
  reviewerNotes,
}: {
  deadlineAt: string;
  formattedDeadline: string;
  complianceProbationDays: number;
  initialNowAt: string;
  reviewerNotes?: string | null;
}) {
  const [now, setNow] = useState(() => new Date(initialNowAt).getTime());
  const deadlineMs = new Date(deadlineAt).getTime();

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <section
      role="alert"
      className="mb-6 rounded-2xl border border-rose-300 bg-rose-50 p-5 shadow-sm sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-bold text-rose-950 sm:text-base">
              SKEAP compliance probation
            </h2>
            <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-rose-900">
              You have been marked Non-Compliant for missing SKEAP requirements. Please submit all required documents by{" "}
              <strong>Due {formattedDeadline}</strong>. Unresolved non-compliance after {complianceProbationDays} days will result in removal from the SKEAP scholarship program.
            </p>
            {reviewerNotes?.trim() ? (
              <div className="mt-3 rounded-xl border border-rose-200 bg-white/80 p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-rose-800">SK Admin review notes</p>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-rose-950">{reviewerNotes}</p>
              </div>
            ) : null}
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-rose-800" aria-live="polite">
              <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
              Time remaining: {formatRemainingTime(deadlineMs - now)}
            </p>
          </div>
        </div>
        <Link
          href="/grantee-dashboard/documents"
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-rose-800"
        >
          Review &amp; Resubmit
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
