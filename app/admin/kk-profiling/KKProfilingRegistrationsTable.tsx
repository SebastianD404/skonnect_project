"use client";

import type { ReactNode } from "react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Search, X } from "lucide-react";
import AdminSearchClearButton from "@/components/admin/AdminSearchClearButton";
import FloatingFeedback from "@/app/components/FloatingFeedback";
import { isKKMemberAgeOutReason } from "@/lib/kk-member-archive";
import { KKProfilingRowActions } from "./KKProfilingRowActions";
import type { KKProfilingRegistration } from "./types";
import { useAdminSearch } from "../AdminSearchContext";
import AdminExportButton from "../AdminExportButton";
import { formatDate } from "@/lib/utils";
import { DEFAULT_ADMIN_TABLE_PAGE_SIZE, normalizeAdminTablePageSize } from "@/lib/admin-pagination";
import type { KKMemberArchiveReasonOption } from "@/lib/kk-member-archive";
import { useKKProfilingTableSearch } from "./KKProfilingTableSearch";
import { useRegistryMembersSearchStatus } from "../registry/RegistryMembersSearchStatus";
import { RegistryMembersViewRowsProvider } from "../registry/RegistryMembersViewRowsContext";
import { getSkeapLifecycleState } from "@/lib/skeap-lifecycle";
import {
  KKProfilingMobileTableSkeleton,
  KKProfilingTableSkeletonRows,
} from "./KKProfilingTableSkeleton";

function rowsForStatus(registrations: KKProfilingRegistration[], statusLabel?: string) {
  const normalizedTab = String(statusLabel ?? "").trim().toLowerCase().replace(/_/g, " ");
  if (!normalizedTab) return registrations;

  return registrations.filter((registration) => {
    const status = getRegistrationStatus(registration).toLowerCase().replace(/_/g, " ");
    if (["pending", "pending application", "pending review"].includes(normalizedTab)) {
      return isPendingQueueRegistration(registration);
    }
    if (normalizedTab === "withdrawn") return status === "withdrawn" || status === "rejected";
    if (normalizedTab === "for physical ctc") return status === "for physical ctc";
    return status === normalizedTab;
  });
}

function getRegistrationStatus(registration: KKProfilingRegistration) {
  return registration.reviewStatus?.trim() || "Pending";
}

function isPendingQueueRegistration(registration: KKProfilingRegistration) {
  const status = getRegistrationStatus(registration).trim().toLowerCase().replace(/_/g, " ");
  return ["pending", "pending application", "pending review", "manual review", "under review"].includes(status);
}

function getRegistrationStatusLabel(registration: KKProfilingRegistration) {
  return getRegistrationStatus(registration);
}

function getArchiveNotificationMessage(
  notification: KKProfilingRegistration["archiveNotification"],
) {
  if (!notification) return "Profile archived; notification delivery status is unavailable.";
  if (
    notification.emailStatus === "SKIPPED_DECEASED" &&
    notification.inAppStatus === "SKIPPED_DECEASED"
  ) {
    return "Profile archived as Deceased.";
  }
  if (notification.inAppStatus === "SENT" && notification.emailStatus === "SENT") {
    return "Profile archived. In-app and email notice sent to resident.";
  }
  if (notification.inAppStatus === "SENT" && notification.emailStatus === "SKIPPED_DEMO") {
    return "Profile archived. In-app notice sent.";
  }
  if (notification.inAppStatus === "SENT") {
    return "Profile archived. In-app notice sent; email could not be sent.";
  }
  if (notification.emailStatus === "SENT") {
    return notification.inAppStatus === "SKIPPED_NO_USER"
      ? "Profile archived. Email notice sent; no SKonnect account was linked for an in-app notice."
      : "Profile archived. Email notice sent; in-app notice could not be saved.";
  }
  return "Profile archived, but resident notifications could not be sent.";
}

export function getSkeapStatusBadge(
  granteeStatus?: string | null,
  applicationStatus?: string | null,
) {
  return getSkeapLifecycleState(granteeStatus, applicationStatus);
}

function DuplicateFlagBadge({ registration }: { registration: KKProfilingRegistration }) {
  if (registration.duplicateFlag === "NAMESAKE_MATCH") {
    return (
      <span
        className="mt-1 inline-flex w-fit items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700"
        title={registration.duplicateNote ?? undefined}
      >
        Namesake — Verify ID
      </span>
    );
  }

  if (registration.duplicateFlag === "TWIN_HOUSEHOLD_MATCH") {
    return (
      <span
        className="mt-1 inline-flex w-fit items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700"
        title={registration.duplicateNote ?? undefined}
      >
        Possible Twin
      </span>
    );
  }

  return null;
}

export function KKProfilingRegistrationsTable({
  registrations,
  statusLabel,
  flat = false,
  fitContainer = false,
  archiveAction = false,
  showMemberRoleColumn = false,
  exportHref,
  exportMenu,
  controlBar,
  pageNumber,
  pageSize,
}: {
  registrations: KKProfilingRegistration[];
  statusLabel?: string;
  flat?: boolean;
  fitContainer?: boolean;
  archiveAction?: boolean;
  showMemberRoleColumn?: boolean;
  exportHref?: string;
  exportMenu?: ReactNode;
  controlBar?: ReactNode;
  pageNumber?: number;
  pageSize?: number;
}) {
  const [rowState, setRowState] = useState(() => ({
    registrations,
    statusLabel,
    rows: rowsForStatus(registrations, statusLabel),
  }));
  let rows = rowState.rows;
  if (rowState.registrations !== registrations || rowState.statusLabel !== statusLabel) {
    rows = rowsForStatus(registrations, statusLabel);
    setRowState({ registrations, statusLabel, rows });
  }
  const [tableQuery, setTableQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [archiveSuccessMessage, setArchiveSuccessMessage] = useState<string | null>(null);
  const [reviewSuccessMessage, setReviewSuccessMessage] = useState<string | null>(null);
  const { searchQuery } = useAdminSearch();
  const pageSearch = useKKProfilingTableSearch();
  const registrySearchStatus = useRegistryMembersSearchStatus();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTableQuery = pageSearch?.query ?? tableQuery;
  const setActiveTableQuery = pageSearch?.setQuery ?? setTableQuery;
  const clearTableSearch = () => {
    setActiveTableQuery("");
    if (pageSearch) return;

    const params = new URLSearchParams(searchParams.toString());
    params.set("page", "1");
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
  const cellPadding = fitContainer
    ? showMemberRoleColumn ? "whitespace-nowrap px-3 py-3.5" : "whitespace-nowrap px-3.5 py-3.5"
    : "whitespace-nowrap px-6 py-4";
  const actionCellPadding = fitContainer
    ? "whitespace-nowrap px-4 py-3.5"
    : "whitespace-nowrap px-6 py-4";
  const deferredTableQuery = useDeferredValue(activeTableQuery);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const rawRequestedStatus = (searchParams.get("status") ?? "pending").toLowerCase();
  const requestedStatus = rawRequestedStatus === "rejected" ? "withdrawn" : rawRequestedStatus;
  const requestedPageValue = Number(searchParams.get("page") ?? "1");
  const requestedPage = Number.isFinite(requestedPageValue) ? Math.max(1, Math.floor(requestedPageValue)) : 1;
  const requestedPageSizeValue = Number(
    searchParams.get("pageSize") ?? String(DEFAULT_ADMIN_TABLE_PAGE_SIZE),
  );
  const requestedPageSize = normalizeAdminTablePageSize(requestedPageSizeValue);
  const statusLabelToParam: Record<string, string> = {
    "for physical ctc": "physical-ctc",
    "pending review": "pending",
  };
  const expectedStatus = statusLabelToParam[String(statusLabel ?? "Pending").toLowerCase()] ??
    String(statusLabel ?? "Pending").toLowerCase();
  const routePending = pathname === "/admin/kk-profiling" && (
    requestedStatus !== expectedStatus ||
    requestedPage !== (pageNumber ?? 1) ||
    requestedPageSize !== (pageSize ?? DEFAULT_ADMIN_TABLE_PAGE_SIZE)
  );
  const isLoading = routePending ||
    pageSearch?.isNavigating === true ||
    registrySearchStatus?.isSearching === true;
  const resultsKey = registrations.map(({ id }) => id).join("|");
  const displayedRowsKey = isLoading ? "loading" : `results-${resultsKey}`;

  useEffect(() => {
    if (!archiveSuccessMessage) return;
    const timer = window.setTimeout(() => setArchiveSuccessMessage(null), 8000);
    return () => window.clearTimeout(timer);
  }, [archiveSuccessMessage]);

  const filteredRows = useMemo(() => {
    const workspaceQuery = deferredSearchQuery.trim().toLowerCase();
    const localQuery = deferredTableQuery.trim().toLowerCase();
    if (!workspaceQuery && !localQuery) return rows;

    return rows.filter((registration) => {
      const searchableText = [
        registration.fullName,
        registration.email,
        registration.youthAgeGroup,
        registration.youthClassification,
        registration.registeredSKVoter,
        registration.reviewStatus,
        registration.requiresManualReview ? "manual review requested" : "",
      ]
        .join(" ")
        .toLowerCase();
      return (!workspaceQuery || searchableText.includes(workspaceQuery)) &&
        (!localQuery || searchableText.includes(localQuery));
    });
  }, [rows, deferredSearchQuery, deferredTableQuery]);

  const handleArchive = async (
    id: string,
    archiveReason: KKMemberArchiveReasonOption,
    customReason: string,
  ): Promise<{ granteeStatus: string; searchQuery: string } | void> => {
    const response = await fetch(`/api/admin/members/${id}/archive`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archiveReason, customReason }),
    });
    const payload = await response.json();
    if (!response.ok) {
      if (
        payload?.blocker &&
        typeof payload.blocker.granteeStatus === "string" &&
        typeof payload.blocker.searchQuery === "string"
      ) {
        return payload.blocker;
      }
      throw new Error(payload?.error || "Failed to archive profile");
    }

    setArchiveSuccessMessage(getArchiveNotificationMessage(payload.archiveNotification));
    setRowState((current) => ({
      ...current,
      rows: current.rows.filter((row) => row.id !== id),
    }));
    setError(null);
    router.refresh();
  };

  const handleUpdate = (updatedRegistration: KKProfilingRegistration) => {
    const normalizedTab = String(statusLabel ?? "").toLowerCase();
    const normalizedUpdated = String(updatedRegistration.reviewStatus ?? "").toLowerCase();
    const wasAutoArchived =
      normalizedUpdated === "archived" &&
      isKKMemberAgeOutReason(updatedRegistration.archivedReason);
    if (wasAutoArchived) {
      setArchiveSuccessMessage(getArchiveNotificationMessage(updatedRegistration.archiveNotification));
      router.refresh();
    }

    // If the updated registration no longer belongs in this tab, remove it and refresh server data
    if (normalizedTab && normalizedUpdated && normalizedTab !== normalizedUpdated) {
      setRowState((current) => ({
        ...current,
        rows: current.rows.filter((row) => row.id !== updatedRegistration.id),
      }));
      return;
    }

    setRowState((current) => ({
      ...current,
      rows: current.rows.map((row) => (row.id === updatedRegistration.id ? updatedRegistration : row)),
    }));
  };

  const handleStatusUpdate = (
    status: "Approved" | "Returned" | "Rejected" | "For Physical CTC",
    registrationId: string,
    successMessage?: string,
  ) => {
    if (successMessage) setReviewSuccessMessage(successMessage);
    const params = new URLSearchParams(searchParams.toString());
    params.set(
      "status",
      status === "Approved"
        ? "pending"
        : status === "Rejected"
          ? "withdrawn"
          : status === "For Physical CTC"
            ? "physical-ctc"
            : status.toLowerCase(),
    );
    params.set("page", "1");
    if (status === "Approved" || status === "Rejected") {
      params.delete("focus");
    } else {
      params.set("focus", registrationId);
    }
    router.push(`/admin/kk-profiling?${params.toString()}`, { scroll: false });
    router.refresh();
  };

  return (
    <div className="space-y-4">
      {error ? <FloatingFeedback message={error} type="error" onDismiss={() => setError(null)} /> : null}
      {reviewSuccessMessage ? (
        <FloatingFeedback
          message={reviewSuccessMessage}
          type="success"
          onDismiss={() => setReviewSuccessMessage(null)}
        />
      ) : null}
      {archiveSuccessMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-[100] flex max-w-[calc(100vw-2rem)] items-start gap-3 rounded-xl border border-slate-200 border-l-4 border-l-amber-500 bg-white px-4 py-3 text-sm text-slate-800 shadow-lg sm:max-w-md"
        >
          <span className="min-w-0 flex-1 font-semibold">
            {archiveSuccessMessage}
            <Link
              href="/admin/members/records"
              className="ml-2 inline-flex font-semibold text-cyan-800 underline underline-offset-2 hover:text-cyan-950"
            >
              View Archived KK Youth
            </Link>
          </span>
          <button
            type="button"
            onClick={() => setArchiveSuccessMessage(null)}
            aria-label="Dismiss archive notification"
            className="ml-1 text-slate-400 transition hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
      <div className={flat ? "relative" : "relative overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm"}>
        {!pageSearch && (
          <RegistryMembersViewRowsProvider rows={filteredRows}>
            {controlBar ?? (
            <div className={`relative flex flex-col items-stretch justify-between gap-3 border-b border-slate-100 bg-slate-50/50 p-4 sm:flex-row sm:items-center ${fitContainer ? "z-40" : ""}`}>
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                <div className="relative block w-full sm:w-80">
                  <label htmlFor="profiling-registrations-search" className="sr-only">
                    Filter the current profiling table
                  </label>
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="profiling-registrations-search"
                    type="search"
                    value={activeTableQuery}
                    onChange={(event) => setActiveTableQuery(event.target.value)}
                    placeholder="Filter by name, email, or classification..."
                    title="Filters rows in the current table view"
                    className="w-full rounded-full border border-slate-200 bg-white py-2 pl-10 pr-9 text-xs text-slate-700 shadow-sm outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/10 placeholder:text-slate-400"
                  />
                  <AdminSearchClearButton query={activeTableQuery} onClear={clearTableSearch} />
                </div>
              </div>
              {exportMenu ?? (exportHref ? (
                <AdminExportButton
                  href={exportHref}
                  className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-xl bg-[#0F3D5C] px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0D2E47] sm:self-auto"
                  iconClassName="h-3.5 w-3.5"
                />
              ) : null)}
            </div>
            )}
          </RegistryMembersViewRowsProvider>
        )}
        {!fitContainer ? (
          <div
            key={displayedRowsKey}
            className="p-3 md:hidden [animation:fadeIn_220ms_ease-out_both] motion-reduce:animate-none"
            aria-busy={isLoading}
          >
            {isLoading ? <KKProfilingMobileTableSkeleton /> : filteredRows.map((registration) => {
              const status = getRegistrationStatusLabel(registration);
              const normalizedStatus = status.toLowerCase();
              const isPending = isPendingQueueRegistration(registration);
              const statusClass = isPending
                ? "border-amber-200 bg-amber-50 text-amber-700"
                : normalizedStatus === "approved"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : normalizedStatus === "withdrawn"
                    ? "border-slate-200 bg-slate-100 text-slate-600"
                    : normalizedStatus === "for physical ctc" || normalizedStatus === "for_physical_ctc"
                      ? "border-sky-200 bg-sky-50 text-sky-700"
                  : normalizedStatus === "pending" || normalizedStatus === "resubmitted"
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : normalizedStatus === "returned" || normalizedStatus === "rejected"
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-slate-200 bg-slate-100 text-slate-700";
              const statusBadgeClass = isPending
                ? "inline-flex shrink-0 items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700"
                : `shrink-0 rounded-lg border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${statusClass}`;

              return (
                <article key={registration.id} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold leading-tight text-slate-900" title={registration.fullName}>
                        {registration.fullName}
                      </h3>
                      <DuplicateFlagBadge registration={registration} />
                      <p className="mt-0.5 truncate text-xs text-slate-500" title={registration.email}>
                        {registration.email}
                      </p>
                    </div>
                    <span className={statusBadgeClass}>
                      {status}
                    </span>
                  </div>

                  <dl className="grid grid-cols-2 gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <dt className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Age Group</dt>
                      <dd className="mt-0.5 truncate font-semibold text-slate-800">{registration.ageGroup ?? registration.youthAgeGroup}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Classification</dt>
                      <dd className="mt-0.5 truncate font-semibold text-slate-800">{registration.youthClassification}</dd>
                    </div>
                  </dl>

                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                    <span className="text-[11px] text-slate-500">
                      Submitted {formatDate(registration.submittedAt)}
                    </span>
                    <KKProfilingRowActions
                      registration={registration}
                      onUpdate={handleUpdate}
                      onStatusUpdate={handleStatusUpdate}
                      cardView
                    />
                  </div>
                </article>
              );
            })}
            {!isLoading && filteredRows.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
                {rows.length === 0
                  ? `No ${statusLabel ? statusLabel.toLowerCase() : "registered"} KK profiles yet.`
                  : "No profiles match your filters."}
              </div>
            ) : null}
          </div>
        ) : null}
        {fitContainer ? (
          <div
            key={displayedRowsKey}
            className="p-3 md:hidden [animation:fadeIn_220ms_ease-out_both] motion-reduce:animate-none"
            aria-busy={isLoading}
          >
            {isLoading ? <KKProfilingMobileTableSkeleton /> : filteredRows.map((registration) => {
              const statusBadge = getSkeapStatusBadge(
                registration.user?.grantee?.status ?? registration.skeapStatus,
                registration.applicationStatus,
              );

              return (
                <article key={registration.id} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-slate-900" title={registration.fullName}>
                        {registration.fullName}
                      </h3>
                      <p className="truncate text-xs text-slate-500" title={registration.email}>
                        {registration.email}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${statusBadge.className}`}>
                      {statusBadge.label}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-y border-slate-100 py-3">
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Age group</dt>
                      <dd className="mt-0.5 text-xs font-medium text-slate-700">{registration.ageGroup ?? registration.youthAgeGroup}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Classification</dt>
                      <dd className="mt-0.5 text-xs font-medium text-slate-700">{registration.youthClassification}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">SK voter</dt>
                      <dd className="mt-0.5 text-xs font-medium text-slate-700">{registration.registeredSKVoter}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Member status</dt>
                      <dd className="mt-0.5 text-xs font-medium text-slate-700">
                        {statusBadge.label}
                      </dd>
                    </div>
                  </dl>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] text-slate-500">
                      Submitted {formatDate(registration.submittedAt)}
                    </span>
                    <KKProfilingRowActions
                      registration={registration}
                      onUpdate={handleUpdate}
                      onStatusUpdate={handleStatusUpdate}
                      compact
                      onArchive={archiveAction ? handleArchive : undefined}
                    />
                  </div>
                </article>
              );
            })}
            {!isLoading && filteredRows.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
                {rows.length === 0
                  ? `No ${statusLabel ? statusLabel.toLowerCase() : "registered"} KK profiles yet.`
                  : "No profiles match your filters."}
              </div>
            ) : null}
          </div>
        ) : null}
        <div
          className="relative hidden w-full overflow-x-auto whitespace-nowrap scrollbar-thin md:block"
          style={{ touchAction: "pan-x", WebkitOverflowScrolling: "touch" }}
          aria-busy={isLoading}
        >
          <table aria-busy={isLoading} className={fitContainer
            ? "w-full min-w-[850px] table-fixed border-collapse text-left text-sm"
            : "min-w-full border-collapse whitespace-nowrap text-left text-sm"}
          >
          {fitContainer ? (
            showMemberRoleColumn ? (
              <colgroup>
                <col className="w-[24%]" />
                <col className="w-[20%]" />
                <col className="w-[16%]" />
                <col className="w-[12%]" />
                <col className="w-[14%]" />
                <col className="w-[14%]" />
              </colgroup>
            ) : (
              <colgroup>
                <col className="w-[26%]" />
                <col className="w-[16%]" />
                <col className="w-[16%]" />
                <col className="w-[9%]" />
                <col className="w-[11%]" />
                <col className="w-[12%]" />
                <col className="w-[10%]" />
              </colgroup>
            )
          ) : null}
          <thead className={`relative z-30 ${flat ? "bg-gradient-to-r from-slate-900 to-cyan-900" : "bg-slate-50 text-slate-600"}`}>
            <tr className={flat
              ? "border-b border-slate-800 text-[11px] font-bold uppercase tracking-widest text-cyan-50"
              : "text-[11px] font-bold uppercase tracking-wider text-slate-600"}
            >
              <th className={cellPadding}>Name</th>
              <th className={`${cellPadding} ${showMemberRoleColumn ? "pr-5" : ""}`}>Age group</th>
              <th className={`${cellPadding} ${showMemberRoleColumn ? "pl-5" : ""}`}>Classification</th>
              <th className={`${cellPadding} ${fitContainer ? "text-center" : ""}`}>SK Voter</th>
              {showMemberRoleColumn ? (
                <th className={`${cellPadding} ${fitContainer ? "text-center" : ""}`}>SKEAP Status</th>
              ) : (
                <>
                  <th className={`${cellPadding} ${fitContainer ? "text-center" : ""}`}>Status</th>
                  <th className={`${cellPadding} ${fitContainer ? "whitespace-nowrap" : ""}`}>Submitted</th>
                </>
              )}
              <th scope="col" className={`${actionCellPadding} text-center`}>{archiveAction ? "Actions" : "Action"}</th>
            </tr>
          </thead>
          <tbody
            key={displayedRowsKey}
            className="divide-y divide-slate-100 bg-white text-slate-700 [animation:fadeIn_220ms_ease-out_both] motion-reduce:animate-none"
          >
              {isLoading ? (
                <KKProfilingTableSkeletonRows
                  showMemberRoleColumn={showMemberRoleColumn}
                  cellPadding={cellPadding}
                  actionCellPadding={actionCellPadding}
                  centerVoter={fitContainer}
                />
              ) : filteredRows.map((registration) => (
                <tr
                  key={registration.id}
                  className="transition-colors hover:bg-slate-50/50"
                >
                      <td className={cellPadding}>
                        <div className="truncate font-semibold text-slate-900" title={registration.fullName}>{registration.fullName}</div>
                        <DuplicateFlagBadge registration={registration} />
                    <div className={`text-xs text-slate-500 ${fitContainer ? "block truncate" : ""}`} title={fitContainer ? registration.email : undefined}>
                      {registration.email}
                    </div>
                  </td>
                      <td className={`${cellPadding} ${showMemberRoleColumn ? "pr-5" : ""}`}>
                    {registration.youthAgeGroup}
                  </td>
                      <td className={`${cellPadding} ${showMemberRoleColumn ? "pl-5" : ""}`}>
                    {registration.youthClassification}
                  </td>
                  <td className={`${cellPadding} ${fitContainer ? "text-center" : ""}`}>{registration.registeredSKVoter}</td>
                  {!showMemberRoleColumn ? (
                    <td className={`${cellPadding} ${fitContainer ? "text-center" : ""}`}>
                        {getRegistrationStatusLabel(registration).toLowerCase() === "approved" ? (
                        <span className={`inline-flex max-w-full items-center whitespace-nowrap rounded-full border border-emerald-200/60 bg-emerald-50 ${fitContainer ? "px-2.5 py-0.5 text-xs font-medium" : "px-2.5 py-1 text-[10px] font-bold"} text-emerald-700`}>
                          Approved
                        </span>
                        ) : getRegistrationStatusLabel(registration).toLowerCase() === "rejected" ? (
                        <div className="flex flex-col items-start gap-1">
                          <span className={`inline-flex max-w-full items-center whitespace-nowrap rounded-full border border-rose-200 bg-rose-50 ${fitContainer ? "px-2.5 py-0.5 text-xs font-medium" : "px-2.5 py-1 text-[10px] font-bold"} text-rose-700`}>
                            Rejected
                          </span>
                          {registration.reviewNotes ? (
                            <span className="max-w-56 truncate text-xs text-slate-500" title={registration.reviewNotes}>
                              Reason: {registration.reviewNotes}
                            </span>
                          ) : null}
                        </div>
                      ) : getRegistrationStatusLabel(registration).toLowerCase() === "withdrawn" ? (
                        <span className={`inline-flex max-w-full items-center whitespace-nowrap rounded-full border border-slate-200 bg-slate-100 ${fitContainer ? "px-2.5 py-0.5 text-xs font-medium" : "px-2.5 py-1 text-[10px] font-bold"} text-slate-600`}>
                          Withdrawn
                        </span>
                      ) : ["for physical ctc", "for_physical_ctc"].includes(
                        getRegistrationStatusLabel(registration).toLowerCase(),
                      ) ? (
                        <span className="inline-flex max-w-full items-center whitespace-nowrap rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700">
                          For Physical CTC
                        </span>
                      ) : isPendingQueueRegistration(registration) ? (
                        <span className="inline-flex max-w-full items-center whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                          {getRegistrationStatusLabel(registration)}
                        </span>
                      ) : (
                        <span className="capitalize text-slate-700">{getRegistrationStatusLabel(registration)}</span>
                      )}
                    </td>
                  ) : null}
                  {showMemberRoleColumn ? (
                    <td className={`${cellPadding} ${fitContainer ? "text-center" : ""}`}>
                      {(() => {
                        const statusBadge = getSkeapStatusBadge(
                          registration.user?.grantee?.status ?? registration.skeapStatus,
                          registration.applicationStatus,
                        );
                        return (
                          <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${statusBadge.className}`}>
                            {statusBadge.label}
                          </span>
                        );
                      })()}
                    </td>
                  ) : (
                    <td className={`${cellPadding} text-slate-500 ${fitContainer ? "whitespace-nowrap" : ""}`}>
                      {formatDate(registration.submittedAt)}
                    </td>
                  )}
                  <td className={`${actionCellPadding} text-center`}>
                    <div className="flex items-center justify-center">
                      <KKProfilingRowActions
                        registration={registration}
                        onUpdate={handleUpdate}
                        onStatusUpdate={handleStatusUpdate}
                        compact={fitContainer}
                        onArchive={archiveAction ? handleArchive : undefined}
                      />
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {!isLoading && (rows.length === 0 || filteredRows.length === 0) ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            {rows.length === 0
              ? `No ${statusLabel ? statusLabel.toLowerCase() : "registered"} KK profiles yet.`
              : "No profiles match your filters."}
          </div>
        ) : null}
        </div>
      </div>
    </div>
  );
}
