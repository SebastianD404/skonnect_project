"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Archive, Eye, GraduationCap, Loader2, Search, X } from "lucide-react";
import { formatDate } from "@/lib/utils";
import type { AcademicJourneyNode } from "@/lib/academic-journey";
import { normalizeSkeapSchoolName } from "@/lib/skeap-school";
import { SkeletonBar } from "../components/AdminSkeletonPrimitives";
import AdminTablePaginationFooter from "../AdminTablePaginationFooter";
import AcademicJourneyHoverCard from "./AcademicJourneyHoverCard";

type JourneyStepperNode = Pick<
  AcademicJourneyNode,
  "index" | "semester" | "yearNumber" | "semesterNumber" | "academicTermCaption" | "status"
>;

export interface GranteeTableRow {
  id: string;
  lastName?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  profileFullName?: string | null;
  fullName: string;
  email: string;
  school: string;
  yearLevel: string;
  currentJourneySemesterIndex: number;
  validatedJourneySemesterIndexes: number[];
  journeyNodes: JourneyStepperNode[];
  journeyConfigured: boolean;
  isDueForGraduation?: boolean;
  status: "ACTIVE" | "PROBATIONARY" | "GRADUATED" | "REMOVED" | "REVOKED";
  graduationReadyAt: string | null;
  isReadyForGraduation?: boolean;
  exitClearanceStatus: "NONE" | "SUBMITTED" | "RETURNED" | "CLEARED";
  exitClearanceUrl?: string | null;
  exitClearanceFileName?: string | null;
  exitClearanceSubmittedAt?: string | null;
  graduationRemarks?: string | null;
  contactNumber: string | null;
  dateEnrolled: string;
  graduatedAt?: string | null;
  retentionExpiresAt?: string | null;
  updatedAt: string;
  detailsHref?: string;
}

const STATUS_LABELS: Record<GranteeTableRow["status"], string> = {
  ACTIVE: "Active",
  PROBATIONARY: "Active",
  GRADUATED: "Graduated",
  REMOVED: "Removed",
  REVOKED: "Revoked",
};

const STATUS_CLASSES: Record<GranteeTableRow["status"], string> = {
  ACTIVE: "bg-emerald-100 text-emerald-700",
  PROBATIONARY: "bg-emerald-100 text-emerald-700",
  GRADUATED: "bg-slate-100 text-slate-700",
  REMOVED: "bg-rose-100 text-rose-700",
  REVOKED: "bg-rose-100 text-rose-700",
};

function hasConfiguredJourney(grantee: GranteeTableRow) {
  return grantee.journeyConfigured && grantee.journeyNodes.length > 0;
}

function GranteeMobileSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-3">
      {Array.from({ length: 5 }, (_, index) => (
        <article
          key={index}
          className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <SkeletonBar width="w-10" height="h-10" className="shrink-0 rounded-full bg-cyan-50" />
              <div className="min-w-0 flex-1 space-y-2">
                <SkeletonBar width={index % 2 ? "w-36" : "w-44"} height="h-4" className="max-w-full" />
                <SkeletonBar width="w-32" height="h-3" className="max-w-full bg-slate-100" />
              </div>
            </div>
            <SkeletonBar width="w-20" height="h-6" className="shrink-0 rounded-full bg-emerald-50" />
          </div>
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3">
            <div className="space-y-2">
              <SkeletonBar width="w-16" height="h-2.5" className="bg-slate-100" />
              <SkeletonBar width="w-28" height="h-3" className="max-w-full" />
            </div>
            <div className="space-y-2">
              <SkeletonBar width="w-20" height="h-2.5" className="bg-slate-100" />
              <SkeletonBar width="w-24" height="h-3" className="max-w-full" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <SkeletonBar width="w-28" height="h-3" />
            <div className="flex gap-2">
              <SkeletonBar width="w-16" height="h-9" className="rounded-lg" />
              <SkeletonBar width="w-9" height="h-9" className="rounded-full" />
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

function GranteeTableSkeletonRows() {
  return (
    <>
      {Array.from({ length: 5 }, (_, index) => (
        <tr key={index} className="h-[72px]" aria-hidden="true">
          <td className="px-3 py-4 sm:px-4">
            <div className="flex items-center gap-3">
              <SkeletonBar width="w-10" height="h-10" className="shrink-0 rounded-full bg-cyan-50" />
              <div className="min-w-0 flex-1 space-y-2">
                <SkeletonBar width={index % 2 ? "w-32" : "w-40"} height="h-3.5" className="max-w-full" />
                <SkeletonBar width="w-28" height="h-3" className="max-w-full bg-slate-100" />
              </div>
            </div>
          </td>
          <td className="px-3 py-4 sm:px-4">
            <div className="space-y-2">
              <SkeletonBar width="w-36" height="h-3.5" className="max-w-full" />
              <SkeletonBar width="w-20" height="h-3" className="max-w-full bg-slate-100" />
            </div>
          </td>
          <td className="px-3 py-4 sm:px-4">
            <SkeletonBar width="w-16" height="h-6" className="rounded-full bg-emerald-50" />
          </td>
          <td className="px-3 py-4 sm:px-4">
            <SkeletonBar width="w-24" height="h-3.5" className="max-w-full" />
          </td>
          <td className="px-3 py-4 sm:px-4">
            <SkeletonBar width="w-20" height="h-3.5" />
          </td>
          <td className="px-3 py-4 text-right sm:px-4">
            <div className="inline-flex items-center justify-end gap-2">
              <SkeletonBar width="w-9" height="h-9" className="rounded-full" />
              <SkeletonBar width="w-9" height="h-9" className="rounded-full" />
            </div>
          </td>
        </tr>
      ))}
    </>
  );
}

export function GranteeStatusTable({
  grantees,
  page,
  pageSize,
  totalCount,
  allCount = totalCount,
  query,
  onQueryChange,
  onClearSearch,
  dueCount = 0,
  dueFilter = false,
  submittedCount = 0,
  submittedFilter = false,
  onGranteeFilterChange,
  isLoading,
  startNavigation,
  onRevokeGrantee,
  onReviewGrantee,
}: {
  grantees: GranteeTableRow[];
  page: number;
  pageSize: number;
  totalCount: number;
  allCount?: number;
  query: string;
  onQueryChange: (query: string) => void;
  onClearSearch: () => void;
  dueCount?: number;
  dueFilter?: boolean;
  submittedCount?: number;
  submittedFilter?: boolean;
  onGranteeFilterChange?: (filter: "all" | "due" | "submitted") => void;
  isLoading: boolean;
  startNavigation: (callback: () => void) => void;
  onRevokeGrantee?: (grantee: GranteeTableRow) => void;
  onReviewGrantee?: (grantee: GranteeTableRow) => void;
}) {
  const [pendingGranteeId, setPendingGranteeId] = useState<string | null>(null);
  const [hoveredJourney, setHoveredJourney] = useState<{
    grantee: GranteeTableRow;
    anchor: HTMLTableCellElement;
  } | null>(null);
  const closeTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [isViewingGrantee, startViewTransition] = useTransition();
  const router = useRouter();

  useEffect(() => () => {
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
  }, []);

  const handleOpen = (grantee: GranteeTableRow, anchor: HTMLTableCellElement) => {
    if (!hasConfiguredJourney(grantee)) return;
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    closeTimeoutRef.current = null;
    setHoveredJourney({ grantee, anchor });
  };

  const handleScheduleClose = () => {
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    closeTimeoutRef.current = setTimeout(() => {
      setHoveredJourney(null);
      closeTimeoutRef.current = null;
    }, 200);
  };

  const handleViewGrantee = (grantee: GranteeTableRow) => {
    const href = grantee.detailsHref;
    if (!href || isViewingGrantee) return;

    setPendingGranteeId(grantee.id);
    startViewTransition(() => router.push(href));
  };

  const emptyMessage = submittedFilter
    ? "No active grantees have submitted exit clearance."
    : dueFilter
      ? "No active grantees are due for graduation."
      : query.trim()
        ? `No active grantees match “${query.trim()}”.`
        : "No active grantees found.";
  const emptyState = (
    <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
      <p>{emptyMessage}</p>
      {query.trim() ? (
        <button
          type="button"
          onClick={onClearSearch}
          className="mt-2 text-xs font-medium text-teal-700 hover:underline"
        >
          Clear search
        </button>
      ) : null}
    </div>
  );

  return (
    <div className="mt-4 flex h-fit flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-sm">
      <div className="flex flex-col items-start justify-between gap-4 border-b border-slate-100 bg-white p-4 sm:flex-row sm:items-center sm:p-5">
        <div className="inline-flex items-center gap-1 rounded-full border border-slate-200/80 bg-slate-100/90 p-1">
          <button
            type="button"
            onClick={() => onGranteeFilterChange?.("all")}
            aria-pressed={!dueFilter && !submittedFilter}
            className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 ${
              !dueFilter && !submittedFilter
                ? "bg-[#0F2942] text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span>All</span>
            <span
              className={`inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
                !dueFilter && !submittedFilter
                  ? "bg-white/15 text-white"
                  : "bg-slate-200/80 text-slate-600"
              }`}
            >
              {allCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onGranteeFilterChange?.("due")}
            aria-pressed={dueFilter}
            className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 ${
              dueFilter
                ? "bg-[#0F2942] text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span>Due for Graduation</span>
            {!dueFilter && dueCount > 0 ? (
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
            ) : null}
            <span
              className={`inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
                dueFilter
                  ? "bg-white/15 text-white"
                  : dueCount > 0
                    ? "bg-amber-100 text-amber-800"
                    : "bg-slate-200/80 text-slate-600"
              }`}
            >
              {dueCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onGranteeFilterChange?.("submitted")}
            aria-pressed={submittedFilter}
            className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 ${
              submittedFilter
                ? "bg-[#0F2942] text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span>Clearance Submitted</span>
            <span
              className={`inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
                submittedFilter
                  ? "bg-white/15 text-white"
                  : "bg-slate-200/80 text-slate-600"
              }`}
            >
              {submittedCount}
            </span>
          </button>
        </div>
        <div className="relative block w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search all active grantees"
            title="Search all active grantees by name, email, contact number, school, or year"
            placeholder="Search name, email, or school..."
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            className="w-full sm:w-80 rounded-full border border-slate-200 bg-white py-2 pl-10 pr-10 text-sm text-slate-700 shadow-sm outline-none placeholder:text-slate-400 transition-colors focus:border-cyan-500"
          />
          {query.length > 0 ? (
            <button
              type="button"
              onClick={onClearSearch}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="relative w-full" aria-busy={isLoading}>
        {isLoading ? (
          <span role="status" aria-live="polite" className="sr-only">
            Searching active grantees
          </span>
        ) : null}
        <div className="flex flex-col gap-3 p-3 md:hidden" aria-busy={isLoading}>
          {isLoading ? <GranteeMobileSkeleton /> : grantees.map((grantee) => (
            <article key={grantee.id} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cyan-900 text-xs font-bold text-cyan-100">
                    {grantee.fullName
                      .split(" ")
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase())
                      .join("")}
                  </div>
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-bold leading-tight text-slate-900" title={grantee.fullName}>
                      {grantee.fullName}
                    </h2>
                    <p className="truncate text-xs text-slate-500" title={grantee.email}>
                      {grantee.email}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center">
                  <div className="flex flex-col items-end gap-1">
                    <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                      grantee.status === "ACTIVE" || grantee.status === "PROBATIONARY"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : STATUS_CLASSES[grantee.status]
                    }`}>
                      {STATUS_LABELS[grantee.status]}
                    </span>
                    {grantee.isDueForGraduation ? (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-800">
                        Due for Graduation
                      </span>
                    ) : null}
                    {grantee.exitClearanceStatus === "SUBMITTED" ? (
                      <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-1 text-[10px] font-semibold text-teal-800">
                        Exit Clearance Pending
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <dl className="grid grid-cols-1 gap-x-3 gap-y-3 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs">
                <div className="min-w-0">
                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">School &amp; year</dt>
                  <dd className="mt-0.5 truncate font-semibold text-slate-800" title={normalizeSkeapSchoolName(grantee.school)}>
                    {normalizeSkeapSchoolName(grantee.school)}
                  </dd>
                  <dd className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">{grantee.yearLevel}</span>
                    {grantee.exitClearanceStatus !== "SUBMITTED" && !grantee.isDueForGraduation && (grantee.isReadyForGraduation ?? Boolean(grantee.graduationReadyAt)) ? (
                      <span
                        title="Ready to Graduate"
                        className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20"
                      >
                        Graduating
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Contact number</dt>
                  <dd className="mt-0.5 truncate font-semibold text-slate-800">
                    {grantee.contactNumber ? (
                      <a href={`tel:${grantee.contactNumber}`} className="hover:text-cyan-800">
                        {grantee.contactNumber}
                      </a>
                    ) : "—"}
                  </dd>
                </div>
              </dl>

              <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                <span className="text-[11px] text-slate-500">
                  Enrolled {formatDate(grantee.dateEnrolled)}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  {grantee.exitClearanceStatus === "SUBMITTED" ? (
                    <button
                      type="button"
                      onClick={() => onReviewGrantee?.(grantee)}
                      className="inline-flex min-h-9 items-center rounded-lg bg-teal-800 px-3 text-xs font-semibold text-white transition-colors hover:bg-teal-900"
                    >
                      <GraduationCap className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      Review &amp; Graduate
                    </button>
                  ) : grantee.detailsHref ? (
                    <button
                      type="button"
                      onClick={() => handleViewGrantee(grantee)}
                      disabled={isViewingGrantee}
                      aria-busy={isViewingGrantee && pendingGranteeId === grantee.id}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-cyan-50 px-3 text-xs font-semibold text-cyan-800 transition-colors hover:bg-cyan-100 disabled:cursor-wait disabled:opacity-60"
                    >
                      {isViewingGrantee && pendingGranteeId === grantee.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      View Profile
                    </button>
                  ) : null}
                  {grantee.status === "ACTIVE" || grantee.status === "PROBATIONARY" ? (
                    <button
                      type="button"
                      onClick={() => onRevokeGrantee?.(grantee)}
                      aria-label={`Revoke scholarship for ${grantee.fullName}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-rose-100 bg-rose-50 text-rose-700 transition hover:border-rose-200 hover:bg-rose-100 hover:text-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
                    >
                      <Archive className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
          {!isLoading && grantees.length === 0 ? (
            emptyState
          ) : null}
        </div>

        <div
          className="hidden w-full overflow-x-auto whitespace-nowrap scrollbar-thin md:block"
          style={{ touchAction: "pan-x", WebkitOverflowScrolling: "touch" }}
          aria-busy={isLoading}
        >
        <table className="w-full min-w-[840px] table-fixed border-collapse text-left text-sm md:min-w-0">
          <thead className="relative z-30 bg-gradient-to-r from-slate-900 to-cyan-900">
            <tr className="border-b border-slate-800 text-[11px] font-bold uppercase tracking-widest text-cyan-50">
              <th className="w-[20%] px-3 py-4 sm:px-4">Name</th>
              <th className="w-[24%] px-3 py-4 sm:px-4">School / Year</th>
              <th className="w-[13%] px-3 py-4 sm:px-4">Status</th>
              <th className="w-[15%] px-3 py-4 sm:px-4">Contact number</th>
              <th className="w-[12%] px-3 py-4 sm:px-4">Enrolled</th>
              <th className="w-[16%] px-3 py-4 text-right sm:px-4">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white text-sm" aria-busy={isLoading}>
            {isLoading ? <GranteeTableSkeletonRows /> : grantees.map((grantee) => (
                  <tr
                    key={grantee.id}
                    className="h-[72px] transition-colors hover:bg-slate-50/70"
                  >
                    <td
                      tabIndex={hasConfiguredJourney(grantee) ? 0 : undefined}
                      aria-label={hasConfiguredJourney(grantee)
                        ? `Academic Journey for ${grantee.fullName}`
                        : undefined}
                      aria-describedby={
                        hasConfiguredJourney(grantee) &&
                        hoveredJourney?.grantee.id === grantee.id
                          ? `academic-journey-${grantee.id}`
                          : undefined
                      }
                      onMouseEnter={hasConfiguredJourney(grantee)
                        ? (event) => handleOpen(grantee, event.currentTarget)
                        : undefined}
                      onMouseLeave={hasConfiguredJourney(grantee)
                        ? handleScheduleClose
                        : undefined}
                      onFocus={hasConfiguredJourney(grantee)
                        ? (event) => handleOpen(grantee, event.currentTarget)
                        : undefined}
                      onBlur={hasConfiguredJourney(grantee)
                        ? handleScheduleClose
                        : undefined}
                      className={`group/name min-w-0 px-3 py-4 sm:px-4 ${
                        hasConfiguredJourney(grantee)
                          ? "cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-600"
                          : ""
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0F3D5C] text-xs font-bold text-white">
                          {grantee.fullName
                            .split(" ")
                            .filter(Boolean)
                            .slice(0, 2)
                            .map((part) => part[0]?.toUpperCase())
                            .join("")}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-900 transition-colors group-hover/name:text-[#0F3D5C]">
                            {grantee.fullName}
                          </div>
                          <div className="truncate text-xs text-slate-500">{grantee.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="min-w-0 px-3 py-4 sm:px-4">
                      <div className="truncate font-medium text-slate-900" title={normalizeSkeapSchoolName(grantee.school)}>
                        {normalizeSkeapSchoolName(grantee.school)}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 md:flex-nowrap">
                        <span className="text-xs text-slate-500 md:min-w-0 md:truncate" title={grantee.yearLevel}>
                          {grantee.yearLevel}
                        </span>
                        {grantee.exitClearanceStatus !== "SUBMITTED" && !grantee.isDueForGraduation && (grantee.isReadyForGraduation ?? Boolean(grantee.graduationReadyAt)) ? (
                          <span
                            title="Ready to Graduate"
                            className="inline-flex shrink-0 items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20"
                          >
                            Graduating
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="align-middle px-3 py-4 sm:px-4">
                      <div className="flex flex-col items-start gap-1">
                        <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${STATUS_CLASSES[grantee.status]}`}>
                          {STATUS_LABELS[grantee.status]}
                        </span>
                        {grantee.isDueForGraduation ? (
                          <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            Due for Graduation
                          </span>
                        ) : null}
                        {grantee.exitClearanceStatus === "SUBMITTED" ? (
                          <span className="inline-flex rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                            Exit Clearance Pending
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="truncate px-3 py-4 sm:px-4" title={grantee.contactNumber ?? undefined}>
                      {grantee.contactNumber ? (
                        <a href={`tel:${grantee.contactNumber}`} className="text-slate-700 hover:text-cyan-800">
                          {grantee.contactNumber}
                        </a>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-4 text-slate-500 sm:px-4">
                      {formatDate(grantee.dateEnrolled)}
                    </td>
                    <td className="px-3 py-4 text-right sm:px-4">
                      <div className="inline-flex items-center justify-end gap-2">
                        {grantee.exitClearanceStatus === "SUBMITTED" ? (
                          <button
                            type="button"
                            onClick={() => onReviewGrantee?.(grantee)}
                            className="inline-flex h-9 items-center justify-center whitespace-nowrap rounded-lg bg-teal-800 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-teal-900"
                          >
                            Review &amp; Graduate
                          </button>
                        ) : null}
                        {grantee.detailsHref && grantee.exitClearanceStatus !== "SUBMITTED" ? (
                          <button
                            type="button"
                            onClick={() => handleViewGrantee(grantee)}
                            disabled={isViewingGrantee}
                            aria-busy={isViewingGrantee && pendingGranteeId === grantee.id}
                            title={
                              isViewingGrantee && pendingGranteeId === grantee.id
                                ? "Loading grantee details"
                                : grantee.status === "GRADUATED"
                                  ? "View archived grantee record"
                                  : "View grantee details"
                            }
                            aria-label={grantee.status === "GRADUATED" ? "View archived grantee record" : "View grantee details"}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-all hover:bg-slate-100 hover:text-slate-900 active:scale-95 disabled:pointer-events-none disabled:opacity-50"
                          >
                            {isViewingGrantee && pendingGranteeId === grantee.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled
                            title="Grantee details unavailable"
                            aria-label="Grantee details unavailable"
                            className="inline-flex h-9 w-9 cursor-not-allowed items-center justify-center rounded-full bg-slate-50 text-slate-400"
                          >
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                        {grantee.status === "ACTIVE" || grantee.status === "PROBATIONARY" ? (
                          <button
                            type="button"
                            onClick={() => onRevokeGrantee?.(grantee)}
                            title="Revoke scholarship"
                            aria-label={`Revoke scholarship for ${grantee.fullName}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-rose-100 bg-rose-50 text-rose-700 transition hover:border-rose-200 hover:bg-rose-100 hover:text-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
                          >
                            <Archive className="h-4 w-4" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
            ))}
            {!isLoading && grantees.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-12 text-center text-sm text-slate-500">
                  <p>{emptyMessage}</p>
                  {query.trim() ? (
                    <button
                      type="button"
                      onClick={onClearSearch}
                      className="mt-2 text-xs font-medium text-teal-700 hover:underline"
                    >
                      Clear search
                    </button>
                  ) : null}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        {hoveredJourney ? (
          <AcademicJourneyHoverCard
            id={hoveredJourney.grantee.id}
            fullName={hoveredJourney.grantee.fullName}
            anchor={hoveredJourney.anchor}
            nodes={hoveredJourney.grantee.journeyNodes}
            validatedCount={hoveredJourney.grantee.validatedJourneySemesterIndexes.length}
            configured={hoveredJourney.grantee.journeyConfigured}
            onMouseEnter={() => handleOpen(hoveredJourney.grantee, hoveredJourney.anchor)}
            onMouseLeave={handleScheduleClose}
          />
        ) : null}
        </div>
      </div>
      <AdminTablePaginationFooter
        totalCount={totalCount}
        page={page}
        pageSize={pageSize}
        basePath="/admin/grantees"
        startNavigation={startNavigation}
      />
    </div>
  );
}
