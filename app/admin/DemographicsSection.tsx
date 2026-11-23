"use client";

import { useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ScholarDistributionAnalytics } from "@/lib/admin-scholar-analytics";
import AnalyticsExportMenu from "./AnalyticsExportMenu";
import { exportAnalyticsCardAsPng, exportAnalyticsTable } from "./analytics-export";

type DemographicsData = Pick<
  ScholarDistributionAnalytics,
  | "activeGranteeGenderDistribution"
  | "youthGenderDistribution"
  | "yearLevelDistribution"
  | "yearLevelBreakdowns"
  | "programOutcomes"
>;

type YearLevelView = "all" | "highSchool" | "college";

const HIGH_SCHOOL_YEAR_LEVEL_COLORS = [
  "#0F2942",
  "#163A5F",
  "#0369A1",
  "#0284C7",
  "#0EA5E9",
  "#38BDF8",
] as const;
const ALL_YEAR_LEVEL_COLORS = [...HIGH_SCHOOL_YEAR_LEVEL_COLORS, "#7DD3FC"] as const;
const COLLEGE_YEAR_LEVEL_COLORS = [
  "#0F2942",
  "#0369A1",
  "#0284C7",
  "#38BDF8",
] as const;

const SEX_SERIES = [
  { key: "male", label: "Male", color: "#0ea5e9" },
  { key: "female", label: "Female", color: "#8b5cf6" },
] as const;

function interpolateBlue(start: string, end: string, amount: number) {
  const channel = (offset: number) => {
    const from = Number.parseInt(start.slice(offset, offset + 2), 16);
    const to = Number.parseInt(end.slice(offset, offset + 2), 16);
    return Math.round(from + (to - from) * amount).toString(16).padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

function getYearLevelColor(index: number, view: YearLevelView, count: number) {
  if (view === "college") return COLLEGE_YEAR_LEVEL_COLORS[index % COLLEGE_YEAR_LEVEL_COLORS.length];
  if (view === "highSchool") return HIGH_SCHOOL_YEAR_LEVEL_COLORS[index % HIGH_SCHOOL_YEAR_LEVEL_COLORS.length];
  if (index < ALL_YEAR_LEVEL_COLORS.length) return ALL_YEAR_LEVEL_COLORS[index];

  const extraColorCount = count - ALL_YEAR_LEVEL_COLORS.length;
  const amount = (index - ALL_YEAR_LEVEL_COLORS.length + 1) / (extraColorCount + 1);
  return interpolateBlue("#7DD3FC", "#BAE6FD", amount);
}

function brightenBlue(hex: string) {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16);
    return Math.round(value + (255 - value) * 0.1).toString(16).padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

function getYearLevelDisplayLabel(yearLevel: string) {
  return yearLevel === "College" ? "HEI" : yearLevel;
}

export default function DemographicsSection({ data }: { data: DemographicsData }) {
  const sexCardRef = useRef<HTMLElement | null>(null);
  const yearCardRef = useRef<HTMLElement | null>(null);
  const outcomesCardRef = useRef<HTMLElement | null>(null);
  const [sexPopulation, setSexPopulation] = useState<"youth" | "grantee">("youth");
  const [yearLevelView, setYearLevelView] = useState<YearLevelView>("all");
  const selectedYearLevelData = data.yearLevelBreakdowns[yearLevelView];
  const yearLevelSubtitle = {
    all: "All educational levels",
    highSchool: "Basic Ed · Junior & Senior High (Grades 7–12)",
    college: "HEI (1st–4th Year)",
  }[yearLevelView];
  const yearLevelTotal = selectedYearLevelData.reduce((total, entry) => total + entry.count, 0);
  const [hoveredYearLevel, setHoveredYearLevel] = useState<string | null>(null);
  const selectedGenderDistribution =
    sexPopulation === "youth" ? data.youthGenderDistribution : data.activeGranteeGenderDistribution;
  const totalBySex =
    selectedGenderDistribution.male +
    selectedGenderDistribution.female;
  const sexCenterLabel = sexPopulation === "youth" ? "Youth" : "Active";
  const sexData = SEX_SERIES.map((series) => ({
    name: series.label,
    count: selectedGenderDistribution[series.key],
    color: series.color,
  }));
  const outcomes = [
    {
      label: "Active Grantees",
      count: data.programOutcomes.activeGrantees,
      indicatorColor: "#10b981",
      segmentClass: "bg-emerald-500",
    },
    {
      label: "Graduated",
      count: data.programOutcomes.graduated,
      indicatorColor: "#0EA5E9",
      segmentClass: "bg-[#0EA5E9]",
    },
    {
      label: "Removed / Revoked",
      count: data.programOutcomes.removedOrRevoked,
      indicatorColor: "#F43F5E",
      segmentClass: "bg-[#F43F5E]",
    },
  ];
  const totalOutcomes = outcomes.reduce((total, outcome) => total + outcome.count, 0);

  const exportSexImage = () =>
    exportAnalyticsCardAsPng(
      sexCardRef.current,
      sexPopulation === "youth"
        ? "youth-population-by-sex.png"
        : "skeap-active-grantees-by-sex.png",
    );
  const exportSexTable = () =>
    exportAnalyticsTable({
      fileName:
        sexPopulation === "youth"
          ? "youth-population-by-sex.xlsx"
          : "skeap-active-grantees-by-sex.xlsx",
      sheetName: sexPopulation === "youth" ? "Youth by Sex" : "Active Grantees by Sex",
      title:
        sexPopulation === "youth"
          ? "Youth Population by Sex"
          : "Active Grantees by Sex",
      headers: ["Sex", sexPopulation === "youth" ? "Total Youth" : "Total Active Grantees"],
      rows: sexData.map(({ name, count }) => [name, count]),
    });
  const exportYearImage = () =>
    exportAnalyticsCardAsPng(yearCardRef.current, "skeap-scholars-by-year-level.png");
  const exportYearTable = () =>
    exportAnalyticsTable({
      fileName: "skeap-scholars-by-year-level.xlsx",
      sheetName: "Scholars by Year",
      title: "SKEAP Scholars by Year Level",
      headers: ["Year Level", "Scholars"],
      rows: selectedYearLevelData.map(({ yearLevel, count }) => [
        getYearLevelDisplayLabel(yearLevel),
        count,
      ]),
    });
  const exportOutcomesImage = () =>
    exportAnalyticsCardAsPng(outcomesCardRef.current, "skeap-program-outcomes.png");
  const exportOutcomesTable = () =>
    exportAnalyticsTable({
      fileName: "skeap-program-outcomes.xlsx",
      sheetName: "Program Outcomes",
      title: "SKEAP Program Outcomes",
      headers: ["Program Outcome", "Scholars", "Percentage"],
      rows: outcomes.map(({ label, count }) => [
        label,
        count,
        totalOutcomes > 0 ? Math.round((count / totalOutcomes) * 100) : 0,
      ]),
    });

  return (
    <section aria-labelledby="demographics-heading">
      <div className="flex items-center gap-4 py-2">
        <h2
          id="demographics-heading"
          className="text-[10px] font-bold uppercase tracking-widest text-slate-400"
        >
          Demographics
        </h2>
        <div aria-hidden="true" className="h-px flex-1 rounded-full bg-slate-200/60" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section
          ref={sexCardRef}
          aria-labelledby="youth-by-sex-title"
          className="min-h-[320px] rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <header className="flex min-h-[52px] items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 id="youth-by-sex-title" className="text-base font-bold text-slate-900">
                {sexPopulation === "youth" ? "KK Youth by Sex" : "Active Grantees by Sex"}
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                {sexPopulation === "youth"
                  ? "Active approved KK youth by sex"
                  : "Active SKEAP scholars by sex"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <div
                role="group"
                aria-label="Sex distribution population"
                className="inline-flex whitespace-nowrap rounded-full bg-slate-100 p-1"
              >
                <button
                  type="button"
                  aria-pressed={sexPopulation === "youth"}
                  onClick={() => setSexPopulation("youth")}
                  className={`rounded-full px-2.5 py-1.5 text-[10px] font-medium transition-colors ${
                    sexPopulation === "youth"
                      ? "bg-slate-800 text-white shadow-sm"
                      : "text-slate-500 hover:bg-slate-200"
                  }`}
                >
                  Youth
                </button>
                <button
                  type="button"
                  aria-pressed={sexPopulation === "grantee"}
                  onClick={() => setSexPopulation("grantee")}
                  className={`rounded-full px-2.5 py-1.5 text-[10px] font-medium transition-colors ${
                    sexPopulation === "grantee"
                      ? "bg-slate-800 text-white shadow-sm"
                      : "text-slate-500 hover:bg-slate-200"
                  }`}
                >
                  Grantees
                </button>
              </div>
              <AnalyticsExportMenu
                label={sexPopulation === "youth" ? "youth population by sex" : "active grantee population by sex"}
                onExportImage={exportSexImage}
                onExportTable={exportSexTable}
              />
            </div>
          </header>
          <div className="mt-3 flex h-[210px] w-full shrink-0 items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={sexData}
                  dataKey="count"
                  nameKey="name"
                  innerRadius="62%"
                  outerRadius="88%"
                  paddingAngle={totalBySex > 0 ? 3 : 0}
                  stroke="#ffffff"
                  strokeWidth={2}
                >
                  {sexData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <text
                  x="50%"
                  y="47%"
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#0f172a"
                  fontSize="20"
                  fontWeight="700"
                  className="tabular-nums"
                  aria-hidden="true"
                >
                  {totalBySex.toLocaleString("en-PH")}
                </text>
                <text
                  x="50%"
                  y="59%"
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#94a3b8"
                  fontSize="10"
                  fontWeight="600"
                  aria-hidden="true"
                >
                  {sexCenterLabel}
                </text>
                <Tooltip
                  formatter={(value) => [
                    Number(value).toLocaleString("en-PH"),
                    sexCenterLabel === "Youth" ? "Youth" : "Active grantees",
                  ]}
                  contentStyle={{ borderRadius: "0.75rem", borderColor: "#e2e8f0", fontSize: "0.75rem" }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            {SEX_SERIES.map((series) => (
              <li key={series.key} className="flex items-center gap-1.5 text-xs text-slate-600">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: series.color }}
                />
                <span>{series.label}</span>
                <span className="font-semibold tabular-nums text-slate-800">
                  {selectedGenderDistribution[series.key].toLocaleString("en-PH")}
                </span>
              </li>
            ))}
          </ul>
          {totalBySex === 0 ? (
            <p className="mt-2 text-center text-xs text-slate-400">
              No Male/Female data to display yet.
            </p>
          ) : null}
        </section>

        <section
          ref={yearCardRef}
          aria-labelledby="scholars-by-year-title"
          className="min-h-[320px] rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <header className="flex flex-wrap items-start justify-between gap-x-2 gap-y-2">
            <div className="min-w-0 flex-1">
              <h3 id="scholars-by-year-title" className="text-base font-bold text-slate-900">
                Scholars by Year Level
              </h3>
              <p className="mt-1 text-xs text-slate-500">{yearLevelSubtitle}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <div
                role="group"
                aria-label="Scholar year-level view"
                className="inline-flex whitespace-nowrap rounded-full bg-slate-100 p-0.5"
              >
                {([
                  ["all", "All"],
                  ["highSchool", "Basic Ed"],
                  ["college", "HEI"],
                ] as const).map(([view, label]) => (
                  <button
                    key={view}
                    type="button"
                    aria-pressed={yearLevelView === view}
                    onClick={() => setYearLevelView(view)}
                    className={`rounded-full px-2 py-1.5 text-[10px] font-semibold transition-colors ${
                      yearLevelView === view
                        ? "bg-slate-800 text-white shadow-sm"
                        : "text-slate-500 hover:bg-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <AnalyticsExportMenu
                label="scholars by year level"
                onExportImage={exportYearImage}
                onExportTable={exportYearTable}
              />
            </div>
          </header>
          <div role="img" aria-label="SKEAP scholars by academic year level" className="mt-4 h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={selectedYearLevelData} margin={{ top: 20, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis
                  dataKey="yearLevel"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "#64748b", fontSize: 10 }}
                  interval={0}
                  tickFormatter={(value: string) => {
                    const displayLabel = getYearLevelDisplayLabel(value);
                    return yearLevelView === "highSchool"
                      ? displayLabel.replace("Grade ", "G")
                      : displayLabel;
                  }}
                />
                <YAxis
                  width={32}
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                />
                <Tooltip
                  content={({ active, label }) => {
                    if (!active) return null;
                    const entry = selectedYearLevelData.find(
                      (item) => item.yearLevel === String(label ?? ""),
                    );
                    if (!entry) return null;
                    const percentage = yearLevelTotal > 0
                      ? (entry.count / yearLevelTotal) * 100
                      : 0;
                    return (
                      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
                        <p className="font-semibold text-slate-900">
                          {getYearLevelDisplayLabel(entry.yearLevel)}
                        </p>
                        <p className="mt-1 tabular-nums text-slate-700">
                          {entry.count.toLocaleString("en-PH")} scholars
                        </p>
                        <p className="tabular-nums text-slate-500">
                          {percentage.toFixed(1)}% share
                        </p>
                      </div>
                    );
                  }}
                  contentStyle={{ borderRadius: "0.75rem", borderColor: "#e2e8f0", fontSize: "0.75rem" }}
                />
                <Bar dataKey="count" name="Scholars" radius={[4, 4, 0, 0]} maxBarSize={38}>
                  <LabelList
                    dataKey="count"
                    position="top"
                    fill="#334155"
                    fontSize={11}
                    fontWeight={600}
                    formatter={(value) => Number(value).toLocaleString("en-PH")}
                  />
                  {selectedYearLevelData.map((entry, index) => {
                    const color = getYearLevelColor(index, yearLevelView, selectedYearLevelData.length);
                    return (
                      <Cell
                        key={entry.yearLevel}
                        fill={hoveredYearLevel === entry.yearLevel ? brightenBlue(color) : color}
                        onMouseEnter={() => setHoveredYearLevel(entry.yearLevel)}
                        onMouseLeave={() => setHoveredYearLevel(null)}
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section
          ref={outcomesCardRef}
          aria-labelledby="program-outcomes-title"
          className="min-h-[320px] rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <header className="flex items-start gap-2">
            <div className="min-w-0">
              <h3 id="program-outcomes-title" className="text-base font-bold text-slate-900">
                Program Outcomes
              </h3>
              <p className="mt-1 text-xs text-slate-500">Historical SKEAP grantee records</p>
            </div>
            <AnalyticsExportMenu
              label="program outcomes"
              onExportImage={exportOutcomesImage}
              onExportTable={exportOutcomesTable}
            />
          </header>
          <div className="mt-4">
            {outcomes.map(({ label, count, indicatorColor }) => {
              const percentage = totalOutcomes > 0 ? Math.round((count / totalOutcomes) * 100) : 0;
              return (
                <div key={label} className="border-b border-slate-100 py-3 last:border-0">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: indicatorColor }}
                      />
                      <span className="font-medium text-slate-700">{label}</span>
                    </div>
                    <div className="flex items-center">
                      <span className="text-lg font-bold tabular-nums text-slate-900">
                        {count.toLocaleString("en-PH")}
                      </span>
                      <span className="ml-2 text-xs tabular-nums text-slate-400">
                        {percentage}%
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${percentage}%`, backgroundColor: indicatorColor }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-5 border-t border-slate-100 pt-4">
            <div
              aria-hidden="true"
              className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100"
            >
              {totalOutcomes > 0
                  ? outcomes.map(({ label, count, segmentClass }, index) => {
                      const share = count / totalOutcomes;
                      const gapReduction = (outcomes.length - 1) * 2 * share;
                      return (
                        <div
                          key={label}
                          className={`h-full ${segmentClass} ${index === 0 ? "rounded-l-full" : ""} ${
                            index === outcomes.length - 1 ? "rounded-r-full" : ""
                          }`}
                          style={{
                            width: `calc(${share * 100}% - ${gapReduction}px)`,
                          }}
                        />
                      );
                    })
                : null}
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-xs font-medium text-slate-500">
                Total historical grantees
              </span>
              <div className="flex items-baseline gap-1.5">
                <span className="text-lg font-bold tabular-nums text-slate-900">
                  {totalOutcomes}
                </span>
                <span className="text-xs font-medium text-slate-400">100%</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </section>
  );
}
