// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ReportPreviewModal from "@/app/admin/reports/ReportPreviewModal";
import type { ReportCard } from "@/app/admin/reports/ReportsDashboard";

const report: ReportCard = {
  title: "Full KK Census Masterlist",
  description: "All approved profiles",
  href: "/api/admin/reports/export?type=full_kk_census&filter=all_approved",
  reportKey: "full_kk_census",
  icon: "users",
  reportType: "STATIC",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Report preview summary strip", () => {
  it("shows safe zero percentages for an empty census", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        generatedAt: "2026-12-02T12:00:00.000Z",
        isAggregate: false,
        previewLimit: 20,
        rows: [],
        columns: [],
        totalCount: 0,
        summaryMetrics: [
          {
            id: "total-records",
            label: "Total Records",
            value: 0,
            subtitle: "All approved profiles",
          },
          {
            id: "in-school-youth",
            label: "In-School Youth",
            value: 0,
            subtitle: "0.0% of records",
            progressPct: 0,
          },
          {
            id: "out-of-school-youth",
            label: "Out-of-School Youth",
            value: 0,
            subtitle: "0.0% of records",
            progressPct: 0,
            tone: "slate",
          },
          {
            kind: "split",
            id: "gender",
            label: "Male / Female",
            leftValue: 0,
            rightValue: 0,
            leftLabel: "Male",
            rightLabel: "Female",
            leftPct: 0,
            rightPct: 0,
          },
        ],
      }),
    }));

    render(
      <ReportPreviewModal
        report={report}
        archivedReasonFilter="all"
        onArchivedReasonChange={vi.fn()}
        archivedStartDate=""
        archivedEndDate=""
        onArchivedDateRangeChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(await screen.findAllByText("0.0% of records")).toHaveLength(2);
    expect(screen.getByText("Male 0.0% · Female 0.0%")).toBeInTheDocument();
    expect(screen.getAllByText("All approved profiles")).toHaveLength(2);
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    const summaryStrip = screen.getByText("Total Records").closest(".grid");
    expect(summaryStrip).toHaveClass("bg-slate-50/70");
    expect(summaryStrip?.children).toHaveLength(4);
    expect(summaryStrip?.querySelectorAll("article")).toHaveLength(4);
    expect(summaryStrip?.querySelector(".h-1\\.5")).toBeNull();
  });
});
