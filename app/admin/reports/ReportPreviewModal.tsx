"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Banknote,
  BarChart2,
  BarChart3,
  GraduationCap,
  Download,
  FileSpreadsheet,
  LoaderCircle,
  PiggyBank,
  UserMinus,
  Users,
  UsersRound,
  Wallet,
  X,
} from "lucide-react";
import type { ReportCard } from "./ReportsDashboard";
import { downloadReport } from "./report-download";
import type { ReportDataset, ReportRow } from "@/lib/report-dataset";
import {
  ARCHIVE_REASON_FILTER_LABELS,
  ARCHIVE_REASON_FILTER_OPTIONS,
} from "./report-filters";

type ReportPreviewModalProps = {
  report: ReportCard;
  archivedReasonFilter: string;
  onArchivedReasonChange: (reason: string) => void;
  archivedStartDate: string;
  archivedEndDate: string;
  onArchivedDateRangeChange: (startDate: string, endDate: string) => void;
  onClose: () => void;
};

type ReportPreviewResponse = ReportDataset & {
  generatedAt: string;
  isAggregate: boolean;
  previewLimit: number;
};

const PHP_CURRENCY_FORMATTER = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function getActiveFilterLabels(
  report: ReportCard,
  archivedReasonFilter: string,
  archivedStartDate: string,
  archivedEndDate: string,
  selectedSemester: string,
) {
  const params = new URL(report.href, "http://reports.local").searchParams;
  const labels: string[] = [];
  if (params.get("filter") === "all_approved") labels.push("Approved profiles");
  if (params.has("classification")) labels.push(params.get("classification") ?? "");
  if (params.get("skVoter") === "true") labels.push("SK Registered Voters");
  if (params.has("semester")) labels.push(`Semester: ${selectedSemester || params.get("semester")}`);
  if (report.reportKey === "archived_youth") {
    if (archivedReasonFilter !== "all") {
      labels.push(`Reason: ${ARCHIVE_REASON_FILTER_LABELS[archivedReasonFilter] ?? archivedReasonFilter}`);
    }
    if (archivedStartDate || archivedEndDate) {
      labels.push(`Archived: ${archivedStartDate || "Any"} – ${archivedEndDate || "Any"}`);
    }
  }
  return labels.filter(Boolean);
}

function formatCell(value: unknown, header: string) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (
    typeof value === "string" &&
    /date| at$/i.test(header) &&
    /^\d{4}-\d{2}-\d{2}T/.test(value)
  ) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat("en-PH", {
        dateStyle: "medium",
        timeZone: "Asia/Manila",
      }).format(date);
    }
  }
  return String(value);
}

function getSemanticBadgeClass(value: string) {
  const normalized = value.trim().toLowerCase();
  if (/out of school|unemployed|pending|probationary|for physical|for review/.test(normalized)) {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  if (/rejected|revoked|removed|returned|deceased/.test(normalized)) {
    return "border-rose-200 bg-rose-50 text-rose-800";
  }
  if (/in school|working youth|employed|student|active|approved|graduated|completed/.test(normalized)) {
    return "border-teal-200 bg-teal-50 text-teal-800";
  }
  return "border-slate-200 bg-slate-100 text-slate-700";
}

function isSemanticBadgeColumn(header: string) {
  return /classification|status|employment|work status/i.test(header);
}

function isMonospaceColumn(header: string) {
  return /contact|phone|mobile|(?:^| )id(?:$| )|amount|incentive|payroll|currency|balance|allowance|total/i.test(header);
}

function SkeletonTable() {
  return (
    <div aria-label="Loading report preview" className="animate-pulse">
      <div className="mb-3 h-4 w-56 rounded bg-slate-200" />
      <div className="overflow-hidden rounded-xl border border-slate-200">
        <div className="h-10 bg-slate-100" />
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="grid grid-cols-4 gap-3 border-t border-slate-100 px-4 py-3"
          >
            {Array.from({ length: 4 }, (_, cellIndex) => (
              <div key={cellIndex} className="h-3 rounded bg-slate-100" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ReportPreviewModal({
  report,
  archivedReasonFilter,
  onArchivedReasonChange,
  archivedStartDate,
  archivedEndDate,
  onArchivedDateRangeChange,
  onClose,
}: ReportPreviewModalProps) {
  const [previewState, setPreviewState] = useState<{
    key: string;
    preview: ReportPreviewResponse | null;
    error: string | null;
  }>({ key: "", preview: null, error: null });
  const [selectedSemester, setSelectedSemester] = useState(() => (
    new URL(report.href, "http://reports.local").searchParams.get("semester")
      ?? report.semesterOptions?.[0]?.value
      ?? ""
  ));
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const makeFilterParams = useCallback(() => {
    const hrefUrl = new URL(report.href, window.location.origin);
    const params = new URLSearchParams(hrefUrl.searchParams);
    params.set("type", report.reportKey);
    if (report.reportKey === "archived_youth") {
      if (archivedReasonFilter === "all") params.delete("archiveReason");
      else params.set("archiveReason", archivedReasonFilter);
      if (archivedStartDate) params.set("startDate", archivedStartDate);
      else params.delete("startDate");
      if (archivedEndDate) params.set("endDate", archivedEndDate);
      else params.delete("endDate");
    }
    if (report.semesterOptions?.length) {
      if (selectedSemester) params.set("semester", selectedSemester);
      else params.delete("semester");
    }
    return params;
  }, [report, archivedEndDate, archivedReasonFilter, archivedStartDate, selectedSemester]);

  const requestKey = [
    report.href,
    report.reportKey,
    archivedReasonFilter,
    archivedStartDate,
    archivedEndDate,
    selectedSemester,
  ].join("|");
  const stateMatchesRequest = previewState.key === requestKey;
  const preview = stateMatchesRequest ? previewState.preview : null;
  const error = stateMatchesRequest ? previewState.error : null;
  const isLoading = !stateMatchesRequest;
  const generatedAt = preview ? new Date(preview.generatedAt) : null;

  useEffect(() => {
    const controller = new AbortController();
    const params = makeFilterParams();
    void fetch(`/api/admin/reports/preview?${params.toString()}`, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload?.error || "Unable to load report preview.");
        }
        return payload as ReportPreviewResponse;
      })
      .then((payload) => {
        setPreviewState({ key: requestKey, preview: payload, error: null });
      })
      .catch((fetchError: unknown) => {
        if (fetchError instanceof DOMException && fetchError.name === "AbortError") return;
        setPreviewState({
          key: requestKey,
          preview: null,
          error: fetchError instanceof Error ? fetchError.message : "Unable to load report preview.",
        });
      });
    return () => controller.abort();
  }, [makeFilterParams, requestKey]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isDownloading) onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isDownloading, onClose]);

  const activeFilters = useMemo(
    () => getActiveFilterLabels(
      report,
      archivedReasonFilter,
      archivedStartDate,
      archivedEndDate,
      selectedSemester,
    ),
    [report, archivedEndDate, archivedReasonFilter, archivedStartDate, selectedSemester],
  );

  const downloadFullReport = async () => {
    setIsDownloading(true);
    setDownloadError(null);
    try {
      const params = Object.fromEntries(makeFilterParams().entries());
      await downloadReport({ href: report.href, title: report.title, params });
    } catch (downloadFailure) {
      setDownloadError(
        downloadFailure instanceof Error ? downloadFailure.message : "Unable to download this report.",
      );
    } finally {
      setIsDownloading(false);
    }
  };

  const closeOnBackdrop = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && !isDownloading) onClose();
  };

  const rows = preview?.rows ?? [];
  const columns = preview?.columns ?? [];
  const aggregate = preview?.isAggregate === true;
  const HeaderIcon = report.reportKey === "demographic_distribution"
    ? BarChart3
    : FileSpreadsheet;
  const isFullCensus = report.reportKey === "full_kk_census";
  const isDisbursedPayouts = report.reportKey === "cash_disbursement_receipts";
  const isUnclaimedPayouts = report.reportKey === "unclaimed_allowances";
  const fundIsDepleted = typeof preview?.fundLeft === "number" && preview.fundLeft <= 0;
  const unclaimedFundAccent = preview?.fundLeft === null || preview?.fundLeft === undefined
    ? "border-t-slate-300"
    : fundIsDepleted
      ? "border-t-rose-500"
      : "border-t-sky-500";
  const unclaimedFundIconColor = preview?.fundLeft === null || preview?.fundLeft === undefined
    ? "text-slate-400"
    : fundIsDepleted
      ? "text-rose-600"
      : "text-sky-600";
  const fundAccent = preview?.fundLeft === null || preview?.fundLeft === undefined
    ? "border-t-slate-300"
    : fundIsDepleted
      ? "border-t-rose-500"
      : "border-t-emerald-500";
  const fundIconColor = preview?.fundLeft === null || preview?.fundLeft === undefined
    ? "text-slate-400"
    : fundIsDepleted
      ? "text-rose-600"
      : "text-emerald-600";
  const summaryIcons = isFullCensus
    ? [Users, GraduationCap, UserMinus, BarChart2] as const
    : isDisbursedPayouts
      ? [Users, Wallet, Banknote, PiggyBank] as const
      : isUnclaimedPayouts
        ? [Users, Wallet, Banknote, PiggyBank] as const
      : [UsersRound, GraduationCap, BarChart3] as const;
  const summaryAccents = isFullCensus
    ? ["border-t-[#0F2A43]", "border-t-emerald-500", "border-t-amber-500", "border-t-sky-500"] as const
    : isDisbursedPayouts
      ? [
          "border-t-[#0F2A43]",
          "border-t-sky-500",
          "border-t-amber-500",
          fundAccent,
        ] as const
    : isUnclaimedPayouts
      ? [
          "border-t-[#0F2A43]",
          "border-t-sky-500",
          "border-t-amber-500",
          unclaimedFundAccent,
        ] as const
      : ["border-t-[#0F2A43]", "border-t-teal-500", "border-t-sky-500"] as const;
  const summaryIconColors = isFullCensus
    ? ["text-[#0F2A43]", "text-emerald-600", "text-amber-600", "text-sky-600"] as const
    : isDisbursedPayouts
      ? [
          "text-[#0F2A43]",
          "text-sky-600",
          "text-amber-600",
          fundIconColor,
        ] as const
    : isUnclaimedPayouts
      ? [
          "text-[#0F2A43]",
          "text-sky-600",
          "text-amber-600",
          unclaimedFundIconColor,
        ] as const
      : ["text-slate-400", "text-slate-400", "text-slate-400"] as const;
  const summaryCardCount = isFullCensus || isDisbursedPayouts || isUnclaimedPayouts ? 4 : 3;
  const summaryGridClass = "grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4";

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm sm:p-5"
      onMouseDown={closeOnBackdrop}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-preview-title"
        className="flex max-h-[90vh] w-[95vw] max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200/80 bg-gradient-to-r from-slate-50 via-white to-teal-50/40 px-6 py-5">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-teal-100 bg-teal-50 text-teal-800 shadow-sm">
              <HeaderIcon aria-hidden="true" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="report-preview-title" className="text-lg font-bold tracking-tight text-slate-900">
                  {report.title}
                </h2>
                {activeFilters.map((label) => (
                  <span
                    key={label}
                    className={`inline-flex max-w-full items-center truncate rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                      label === "Approved profiles"
                        ? "border-teal-200 bg-teal-50 text-teal-800"
                        : "border-slate-200 bg-white/80 text-slate-600"
                    }`}
                  >
                    {label}
                  </span>
                ))}
              </div>
              <p className="mt-1 text-sm leading-5 text-slate-500">{report.description}</p>
              {generatedAt && !Number.isNaN(generatedAt.getTime()) ? (
                <span className="mt-2 inline-flex max-w-full rounded-full border border-slate-200 bg-white/80 px-3 py-1 text-[11px] font-medium text-slate-500">
                  Generated{" "}
                  {new Intl.DateTimeFormat("en-PH", {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "Asia/Manila",
                  }).format(generatedAt)}
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isDownloading}
              aria-label="Close report preview"
              className="shrink-0 rounded-full border border-slate-200 bg-white p-2 text-slate-500 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 disabled:opacity-50"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="shrink-0 border-b border-slate-100 px-6 py-4">
          {report.semesterOptions?.length ? (
            <label className="mb-3 block max-w-sm space-y-1 text-xs font-semibold text-slate-600">
              <span>Semester</span>
              <select
                aria-label="Filter report by semester"
                value={selectedSemester}
                onChange={(event) => setSelectedSemester(event.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/10"
              >
                {report.semesterOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
          ) : null}
          <div className={`grid ${summaryGridClass}`}>
          {preview?.summary.map((metric, index) => {
            const SummaryIcon = summaryIcons[index % summaryIcons.length];
            const isCurrencyMetric = isDisbursedPayouts
              ? metric.label !== "Total Recipients"
              : isUnclaimedPayouts
                ? metric.label !== "Unclaimed Scholars"
                : false;
            const metricValue = typeof metric.value === "number"
              ? isCurrencyMetric
                ? PHP_CURRENCY_FORMATTER.format(metric.value)
                : metric.value.toLocaleString("en-PH")
              : metric.label.toLowerCase() === "semester"
                ? metric.value.replace(/\b(First|Second) Semester$/i, "$1 Sem")
                : metric.value;
            return (
              <div
                key={metric.label}
                className={`h-[100px] min-w-0 rounded-xl border border-slate-200/80 border-t-2 bg-gradient-to-b from-white to-slate-50/60 p-4 shadow-xs ${summaryAccents[index % summaryAccents.length]}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {metric.label}
                  </p>
                  <SummaryIcon aria-hidden="true" className={`h-4 w-4 shrink-0 ${summaryIconColors[index % summaryIconColors.length]}`} />
                </div>
                <p className="mt-2 truncate text-xl font-bold tabular-nums text-slate-900">
                  {metricValue}
                </p>
              </div>
            );
          })}
          {isLoading
            ? Array.from({ length: summaryCardCount }, (_, index) => (
                <div key={index} className="h-[100px] animate-pulse rounded-xl border border-slate-100 bg-slate-100/70" />
              ))
            : null}
          </div>
        </div>

        {report.reportKey === "archived_youth" ? (
          <div className="flex shrink-0 flex-wrap items-end gap-3 border-b border-slate-100 px-6 py-3">
            <label className="min-w-52 flex-1 space-y-1 text-xs font-medium text-slate-600">
              <span>Filter by archive reason</span>
              <select
                value={archivedReasonFilter}
                onChange={(event) => onArchivedReasonChange(event.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/10"
              >
                {ARCHIVE_REASON_FILTER_OPTIONS.map(({ value, label }) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-slate-600">
              <span>Archived from</span>
              <input
                type="date"
                value={archivedStartDate}
                onChange={(event) => onArchivedDateRangeChange(event.target.value, archivedEndDate)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/10"
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-slate-600">
              <span>Archived through</span>
              <input
                type="date"
                value={archivedEndDate}
                onChange={(event) => onArchivedDateRangeChange(archivedStartDate, event.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/10"
              />
            </label>
          </div>
        ) : null}

        <main className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {error ? (
            <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {error}
            </p>
          ) : isLoading ? (
            <SkeletonTable />
          ) : preview ? (
            <div className="flex h-full min-h-0 flex-col">
              <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-500">
                  {aggregate
                    ? `Showing ${rows.length.toLocaleString("en-PH")} of ${preview.totalCount.toLocaleString("en-PH")} records`
                    : `Showing top ${Math.min(preview.previewLimit, preview.totalCount).toLocaleString("en-PH")} of ${preview.totalCount.toLocaleString("en-PH")} records`}
                </p>
                <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-500">
                  Scroll horizontally to view all columns →
                </span>
              </div>
              <div className="max-h-[400px] overflow-x-auto overflow-y-auto rounded-xl border border-slate-200/90 bg-white shadow-sm">
                <table className="w-max min-w-full border-separate border-spacing-0 text-left text-sm">
                  <thead className="text-white">
                    <tr className="sticky top-0 z-20 bg-[#0F2A43] text-white">
                      {columns.map((column, index) => (
                        <th
                          key={`${column.key}-${index}`}
                          className={`whitespace-nowrap px-4 py-3 font-semibold ${
                            index === 0 ? "sticky left-0 top-0 z-30 bg-[#0F2A43]" : ""
                          }`}
                        >
                          {column.header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-slate-700">
                    {rows.length ? rows.map((row: ReportRow, rowIndex) => (
                      <tr key={rowIndex} className="group border-b border-slate-100 transition-colors hover:bg-sky-50/40">
                        {columns.map((column, columnIndex) => (
                          <td
                            key={`${column.key}-${columnIndex}`}
                            className={`whitespace-nowrap px-4 py-3 align-top ${
                              columnIndex === 0
                                ? "sticky left-0 z-10 bg-white shadow-[2px_0_6px_-2px_rgba(15,23,42,0.08)] group-hover:bg-slate-50"
                                : ""
                            }`}
                          >
                            {isSemanticBadgeColumn(column.header) && typeof row[column.key] === "string" ? (
                              <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${getSemanticBadgeClass(String(row[column.key]))}`}>
                                {formatCell(row[column.key], column.header)}
                              </span>
                            ) : (
                              <span className={isMonospaceColumn(column.header) ? "font-mono text-xs text-slate-600" : ""}>
                                {formatCell(row[column.key], column.header)}
                              </span>
                            )}
                          </td>
                        ))}
                      </tr>
                    )) : (
                      <tr>
                        <td colSpan={Math.max(columns.length, 1)} className="whitespace-nowrap px-4 py-3 text-center align-middle text-sm text-slate-500">
                          No records match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {preview.grandTotalRow ? (
                    <tfoot className="sticky bottom-0 z-10 border-t-2 border-slate-300 bg-slate-50 font-bold text-slate-900">
                      <tr>
                        {columns.map((column, index) => (
                          <td key={`${column.key}-${index}`} className="whitespace-nowrap px-4 py-3">
                            {formatCell(preview.grandTotalRow?.[column.key], column.header)}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  ) : null}
                </table>
              </div>
            </div>
          ) : null}
        </main>

        <footer className="sticky bottom-0 z-20 flex shrink-0 flex-col-reverse gap-3 border-t border-slate-200/80 bg-slate-50/80 px-6 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            {downloadError ? <p role="alert" className="text-xs text-rose-700">{downloadError}</p> : null}
            {report.reportKey === "demographic_distribution" ? (
              <p className="text-xs text-slate-500">{preview?.note}</p>
            ) : null}
          </div>
          <div className="flex shrink-0 justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isDownloading}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-50"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => void downloadFullReport()}
              disabled={isLoading || Boolean(error) || isDownloading}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#0F2A43] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0b2035] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
            >
              {isDownloading ? (
                <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Download aria-hidden="true" className="h-4 w-4" />
              )}
              {isDownloading ? "Preparing..." : "Download .XLSX"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
