"use client";

import type { LucideIcon } from "lucide-react";

export type ReportSummaryMetric =
  | {
      kind?: "single";
      id: string;
      label: string;
      value: string | number;
      subtitle: string;
      icon?: LucideIcon;
      progressPct?: number;
      tone?: "teal" | "slate";
    }
  | {
      kind: "split";
      id: string;
      label: string;
      leftValue: string | number;
      rightValue: string | number;
      leftLabel: string;
      rightLabel: string;
      leftPct: number;
      rightPct: number;
      icon?: LucideIcon;
    };

type ReportSummaryStripProps = {
  metrics: ReportSummaryMetric[];
  loading?: boolean;
  loadingCount?: number;
};

function clampPercentage(value: number) {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
}

function formatValue(value: string | number) {
  return typeof value === "number" ? value.toLocaleString("en-PH") : value;
}

function getGridColumns(metricCount: number) {
  if (metricCount <= 1) return "lg:grid-cols-1";
  if (metricCount === 2) return "lg:grid-cols-2";
  if (metricCount === 3) return "lg:grid-cols-3";
  return "lg:grid-cols-4";
}

export default function ReportSummaryStrip({
  metrics,
  loading = false,
  loadingCount = 4,
}: ReportSummaryStripProps) {
  if (!loading && metrics.length === 0) return null;

  const metricCount = loading ? Math.max(1, loadingCount) : metrics.length;
  const gridColumns = getGridColumns(metricCount);
  const containerClassName = `grid grid-cols-1 sm:grid-cols-2 ${gridColumns} divide-y divide-slate-200/80 rounded-xl border border-slate-200/80 bg-slate-50/70 sm:divide-x sm:divide-y-0`;
  const cellColumnRules = metricCount >= 4
    ? "sm:[&>*:nth-child(2n+1)]:border-l-0 lg:[&>*:nth-child(4n+1)]:border-l-0"
    : metricCount === 3
      ? "sm:[&>*:nth-child(2n+1)]:border-l-0 lg:[&>*:nth-child(3n+1)]:border-l-0"
      : "sm:[&>*:nth-child(2n+1)]:border-l-0";

  return (
    <div className={`${containerClassName} ${cellColumnRules}`}>
      {loading
        ? Array.from({ length: metricCount }, (_, index) => (
            <div key={`loading-${index}`} className="flex min-h-[132px] flex-col justify-between p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="h-3 w-2/3 animate-pulse rounded bg-slate-200" />
                <div className="h-4 w-4 animate-pulse rounded bg-slate-200" />
              </div>
              <div>
                <div className="mt-2 h-6 w-20 animate-pulse rounded bg-slate-200" />
                <div className="mt-2 h-3 w-1/2 animate-pulse rounded bg-slate-200" />
                <div className="mt-2 h-1 w-full animate-pulse rounded-full bg-slate-200/70" />
              </div>
            </div>
          ))
        : metrics.map((metric) => {
            const Icon = metric.icon;
            const isSplit = metric.kind === "split";
            const progressPct = isSplit ? null : metric.progressPct;
            const clampedProgress = progressPct === undefined || progressPct === null
              ? null
              : clampPercentage(progressPct);
            const leftPct = isSplit ? clampPercentage(metric.leftPct) : 0;
            const rightPct = isSplit ? clampPercentage(metric.rightPct) : 0;

            return (
              <article
                key={metric.id}
                className="flex min-h-[132px] flex-col justify-between p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-[11px] font-medium tracking-wider text-slate-500 uppercase">
                    {metric.label}
                  </p>
                  {Icon ? <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" /> : null}
                </div>

                <div className="mt-2">
                  {isSplit ? (
                    <p className="text-2xl font-semibold leading-none tracking-tight text-slate-900 tabular-nums">
                      {formatValue(metric.leftValue)}
                      <span className="mx-2 font-normal text-slate-300">/</span>
                      {formatValue(metric.rightValue)}
                    </p>
                  ) : (
                    <p className="text-2xl font-semibold leading-none tracking-tight text-slate-900 tabular-nums">
                      {formatValue(metric.value)}
                    </p>
                  )}
                  <p className="mt-2 min-h-4 text-xs text-slate-500">
                    {isSplit
                      ? `${metric.leftLabel} ${leftPct.toFixed(1)}% · ${metric.rightLabel} ${rightPct.toFixed(1)}%`
                      : metric.subtitle}
                  </p>
                  <div
                    className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-200/70"
                    {...(isSplit
                      ? {
                          role: "img",
                          "aria-label": `${metric.leftLabel} ${leftPct.toFixed(1)}%, ${metric.rightLabel} ${rightPct.toFixed(1)}%`,
                        }
                      : clampedProgress !== null
                        ? {
                            role: "progressbar",
                            "aria-label": `${metric.label} share`,
                            "aria-valuemin": 0,
                            "aria-valuemax": 100,
                            "aria-valuenow": clampedProgress,
                          }
                        : { "aria-hidden": true })}
                  >
                    {isSplit ? (
                      <div className="flex h-full w-full">
                        <div className="h-full bg-teal-700" style={{ width: `${leftPct}%` }} />
                        <div className="h-full bg-slate-400" style={{ width: `${rightPct}%` }} />
                      </div>
                    ) : clampedProgress !== null ? (
                      <div
                        className={`h-full rounded-full ${metric.tone === "slate" ? "bg-slate-700" : "bg-teal-700"}`}
                        style={{ width: `${clampedProgress}%` }}
                      />
                    ) : (
                      <div className="h-full w-full bg-teal-700/20" />
                    )}
                  </div>
                </div>
              </article>
            );
          })}
    </div>
  );
}
