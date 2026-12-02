"use client";

import { useEffect, useOptimistic, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarClock } from "lucide-react";
import { useAdminSearch } from "./AdminSearchContext";
import { GranteeStatusTable, type GranteeTableRow } from "./grantees/GranteeStatusTable";
import GraduationAction from "./grantees/[id]/GraduationAction";
import FloatingFeedback from "@/app/components/FloatingFeedback";
import RevokeGranteeModal from "./submissions/RevokeGranteeModal";

type RevocationNotificationStatus = "NOT_REQUIRED" | "PENDING" | "SENDING" | "FAILED" | "SENT";

function isRevocationNotificationStatus(value: unknown): value is RevocationNotificationStatus {
  return value === "NOT_REQUIRED" || value === "PENDING" || value === "SENDING" || value === "FAILED" || value === "SENT";
}

interface AdminGranteesPageClientProps {
  grantees: GranteeTableRow[];
  page: number;
  pageSize: number;
  totalCount: number;
  allCount?: number;
  query: string;
  dueCount?: number;
  submittedCount?: number;
}

export default function AdminGranteesPageClient({
  grantees,
  page,
  pageSize,
  totalCount,
  allCount = totalCount,
  query,
  dueCount = 0,
  submittedCount = 0,
}: AdminGranteesPageClientProps) {
  const { searchQuery, setSearchQuery } = useAdminSearch();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isLoading, startTransition] = useTransition();
  const routeQuery = searchParams.get("q") ?? searchParams.get("search") ?? "";
  const routeTab = searchParams.get("filter");
  const [optimisticTab, setOptimisticTab] = useOptimistic<"all" | "due" | "submitted">(
    routeTab === "due" || routeTab === "submitted" ? routeTab : "all",
  );
  const graduateId = searchParams.get("graduateId");
  const [graduationCandidate, setGraduationCandidate] = useState<GranteeTableRow | null>(() => {
    const linkedId = searchParams.get("graduateId");
    return linkedId ? grantees.find((grantee) => grantee.id === linkedId) ?? null : null;
  });

  useEffect(() => {
    setSearchQuery(routeQuery);
  }, [routeQuery, setSearchQuery]);

  useEffect(() => {
    const nextQuery = searchQuery.trim();
    if (routeQuery === nextQuery) return;

    const timeout = window.setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());
      if (nextQuery) params.set("q", nextQuery);
      else params.delete("q");
      params.delete("search");
      params.set("page", "1");
      const queryString = params.toString();
      startTransition(() => {
        router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
      });
    }, 250);

    return () => window.clearTimeout(timeout);
  }, [pathname, router, routeQuery, searchParams, searchQuery, startTransition]);

  useEffect(() => {
    if (!graduateId) return;
    const candidate = grantees.find((grantee) => grantee.id === graduateId);
    if (!candidate) return;
    if (graduationCandidate?.id !== candidate.id) {
      void Promise.resolve().then(() => setGraduationCandidate(candidate));
    }

    const params = new URLSearchParams(searchParams.toString());
    params.delete("graduateId");
    const queryString = params.toString();
    startTransition(() => {
      router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
    });
  }, [graduateId, grantees, graduationCandidate?.id, pathname, router, searchParams, startTransition]);

  const clearSearch = () => {
    setSearchQuery("");
    const params = new URLSearchParams(searchParams.toString());
    params.delete("q");
    params.delete("search");
    params.set("page", "1");
    const queryString = params.toString();
    startTransition(() => {
      router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
    });
  };

  const changeGranteeFilter = (filter: "all" | "due" | "submitted") => {
    const params = new URLSearchParams(searchParams.toString());
    if (filter === "due" || filter === "submitted") params.set("filter", filter);
    else params.delete("filter");
    params.set("page", "1");
    const queryString = params.toString();
    startTransition(() => {
      setOptimisticTab(filter);
      router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
    });
  };

  const isSearchLoading = searchQuery.trim() !== query;
  const activeGraduationCandidate = graduationCandidate;
  const [scholarshipCandidate, setScholarshipCandidate] = useState<GranteeTableRow | null>(null);
  const [isRevokingGrantee, setIsRevokingGrantee] = useState(false);
  const [revocationError, setRevocationError] = useState<string | null>(null);
  const [revocationSaved, setRevocationSaved] = useState(false);
  const [notificationStatus, setNotificationStatus] = useState<RevocationNotificationStatus | null>(null);
  const [archiveRefreshFailed, setArchiveRefreshFailed] = useState(false);
  const [revocationNotice, setRevocationNotice] = useState<string | null>(null);
  const [revocationSuccess, setRevocationSuccess] = useState<string | null>(null);
  const [deadlineCheckRunning, setDeadlineCheckRunning] = useState(false);
  const [deadlineCheckNotice, setDeadlineCheckNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!deadlineCheckNotice) return;
    const timeout = window.setTimeout(() => setDeadlineCheckNotice(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [deadlineCheckNotice]);

  const runDeadlineCheck = async () => {
    setDeadlineCheckRunning(true);
    setDeadlineCheckNotice(null);
    try {
      const response = await fetch("/api/admin/skeap/compliance-deadlines", {
        method: "POST",
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(
          typeof result.error === "string" ? result.error : "Deadline check failed.",
        );
      }
      const warningsSent =
        typeof result.warningsSent === "number" ? result.warningsSent : 0;
      setDeadlineCheckNotice(
        `Deadline check complete: ${warningsSent} warning(s) sent`,
      );
    } catch (error) {
      setDeadlineCheckNotice(
        error instanceof Error ? error.message : "Deadline check failed.",
      );
    } finally {
      setDeadlineCheckRunning(false);
    }
  };

  const handleRevokeGranteeRequest = (grantee: GranteeTableRow) => {
    setScholarshipCandidate(grantee);
    setRevocationSuccess(null);
    setRevocationError(null);
    setRevocationNotice(null);
    setRevocationSaved(false);
    setNotificationStatus(null);
    setArchiveRefreshFailed(false);
  };

  const closeRevokeGranteeModal = () => {
    setScholarshipCandidate(null);
    setRevocationError(null);
    setRevocationNotice(null);
    setRevocationSaved(false);
    setNotificationStatus(null);
    setArchiveRefreshFailed(false);
  };

  const confirmRevokeGrantee = async (
    granteeId: string,
    reason: string,
    additionalNotes: string,
    isPermanentlyDisqualified: boolean,
    proofType: string,
    proofFile: File | null,
  ) => {
    if (!scholarshipCandidate || scholarshipCandidate.id !== granteeId) return;
    setIsRevokingGrantee(true);
    setRevocationError(null);
    setRevocationNotice(null);

    try {
      const body = new FormData();
      body.set("status", "REVOKED");
      body.set("reason", reason);
      body.set("additionalNotes", additionalNotes);
      body.set("isPermanentlyDisqualified", String(isPermanentlyDisqualified));
      body.set("proofType", proofType);
      if (proofFile) body.set("proofFile", proofFile, proofFile.name);

      const response = await fetch(`/api/admin/grantees/${granteeId}`, {
        method: "PATCH",
        body,
      });

      const data = await response.json().catch(() => ({}));
      if (data?.revocationStatus === "REVOKED") {
        const nextNotificationStatus = isRevocationNotificationStatus(data.notificationStatus)
          ? data.notificationStatus
          : "SENDING";
        const nextArchiveRefreshFailed =
          data.archiveRefreshStatus === "FAILED" ||
          data.activeGranteesRefreshStatus === "FAILED";
        const complete =
          (nextNotificationStatus === "SENT" || nextNotificationStatus === "NOT_REQUIRED") &&
          !nextArchiveRefreshFailed;

        setRevocationSaved(true);
        setNotificationStatus(nextNotificationStatus);
        setArchiveRefreshFailed(nextArchiveRefreshFailed);
        setRevocationNotice(typeof data.error === "string" ? data.error : null);
        router.refresh();

        if (complete) {
          setRevocationSuccess(`${scholarshipCandidate.fullName} was revoked and moved to Revoked Grantees.`);
          closeRevokeGranteeModal();
        }
        return;
      }
      if (!response.ok) {
        throw new Error(data?.error || "Failed to revoke scholarship");
      }

      throw new Error("The server response did not confirm the revocation state.");
    } catch (error) {
      setRevocationError(error instanceof Error ? error.message : "Failed to revoke scholarship");
    } finally {
      setIsRevokingGrantee(false);
    }
  };

  return (
    <>
      <div className="flex w-full flex-col gap-6 pb-12">
        <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Grantee Status</span>
            <h1 className="mb-1.5 mt-0.5 text-2xl font-bold tracking-tight text-slate-900">Track scholar progress</h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-500">
              See the latest status, school program, and enrollment details for every approved grantee.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void runDeadlineCheck()}
            disabled={deadlineCheckRunning}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <CalendarClock className={`h-4 w-4 ${deadlineCheckRunning ? "animate-pulse" : ""}`} aria-hidden="true" />
            {deadlineCheckRunning ? "Checking deadlines..." : "Run Deadline Check"}
          </button>
        </header>
        {deadlineCheckNotice ? (
          <p role="status" aria-live="polite" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            {deadlineCheckNotice}
          </p>
        ) : null}

        <GranteeStatusTable
          grantees={grantees}
          page={page}
          pageSize={pageSize}
          totalCount={totalCount}
          allCount={allCount}
          query={searchQuery}
          onQueryChange={setSearchQuery}
          onClearSearch={clearSearch}
          dueCount={dueCount}
          dueFilter={optimisticTab === "due"}
          submittedCount={submittedCount}
          submittedFilter={optimisticTab === "submitted"}
          onGranteeFilterChange={changeGranteeFilter}
          isLoading={isLoading || isSearchLoading}
          startNavigation={(callback) => startTransition(callback)}
          onRevokeGrantee={handleRevokeGranteeRequest}
          onReviewGrantee={setGraduationCandidate}
        />
      </div>
      {scholarshipCandidate ? (
        <RevokeGranteeModal
          granteeId={scholarshipCandidate.id}
          granteeName={scholarshipCandidate.fullName}
          open={Boolean(scholarshipCandidate)}
          submitting={isRevokingGrantee}
          error={revocationError}
          notificationStatus={notificationStatus}
          revocationSaved={revocationSaved}
          archiveRefreshFailed={archiveRefreshFailed}
          notice={revocationNotice}
          onClose={closeRevokeGranteeModal}
          onConfirm={(granteeId, reason, additionalNotes, isPermanentlyDisqualified, proofType, proofFile) => {
            void confirmRevokeGrantee(
              granteeId,
              reason,
              additionalNotes,
              isPermanentlyDisqualified,
              proofType,
              proofFile,
            );
          }}
        />
      ) : null}
      {activeGraduationCandidate ? (
        <GraduationAction
          key={activeGraduationCandidate.id}
          granteeId={activeGraduationCandidate.id}
          granteeName={activeGraduationCandidate.fullName}
          exitClearanceUrl={activeGraduationCandidate.exitClearanceUrl ?? null}
          exitClearanceFileName={activeGraduationCandidate.exitClearanceFileName ?? null}
          exitClearanceSubmittedAt={activeGraduationCandidate.exitClearanceSubmittedAt ?? null}
          initiallyOpen
          hideTrigger
          onClose={() => setGraduationCandidate(null)}
        />
      ) : null}
      {revocationSuccess ? (
        <FloatingFeedback
          message={revocationSuccess}
          type="success"
          onDismiss={() => setRevocationSuccess(null)}
        />
      ) : null}
    </>
  );
}
