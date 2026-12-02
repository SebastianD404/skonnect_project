// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import ReportPreviewModal from "@/app/admin/reports/ReportPreviewModal";
import type { ReportCard } from "@/app/admin/reports/ReportsDashboard";

const mocks = vi.hoisted(() => ({ downloadReport: vi.fn() }));

vi.mock("@/app/admin/reports/report-download", () => ({ downloadReport: mocks.downloadReport }));

const report: ReportCard = {
  title: "Archived/Aged-Out Youth Records",
  description: "Archived profiles",
  href: "/api/admin/reports/export?type=archived_youth",
  reportKey: "archived_youth",
  icon: "archive",
  reportType: "ARCHIVED_RECORDS",
};

function previewPayload() {
  return {
    title: report.title,
    columns: [{ header: "Full Name", key: "fullName" }],
    rows: [{ fullName: "Resident One" }],
    summaryMetrics: [
      {
        id: "total-records",
        label: "Total Records",
        value: 1,
        subtitle: "Records matching this report's filters",
      },
      {
        id: "semester",
        label: "Semester",
        value: "2026-2027 First Semester",
        subtitle: "Current reporting term",
      },
    ],
    totalCount: 1,
    generatedAt: "2026-11-18T10:00:00.000Z",
    isAggregate: false,
    previewLimit: 20,
  };
}

describe("ReportPreviewModal", () => {
  it("renders the disbursed payout financial KPIs as currency", async () => {
    const payoutReport: ReportCard = {
      ...report,
      title: "Disbursed SKEAP Payouts",
      description: "Selected-semester payout records",
      href: "/api/admin/reports/export?type=cash_disbursement_receipts&semester=2026-2027%20First%20Semester",
      reportKey: "cash_disbursement_receipts",
      semesterOptions: [
        { value: "2026-2027 First Semester", label: "2026-2027 First Semester" },
        { value: "2026-2027 Second Semester", label: "2026-2027 Second Semester (Current)" },
      ],
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ...previewPayload(),
        title: payoutReport.title,
        summaryMetrics: [
          { id: "total-recipients", label: "Total Recipients", value: 7, subtitle: "Recipients with confirmed payouts" },
          { id: "allocated-budget", label: "Allocated Budget", value: "₱50,000.00", subtitle: "Current semester budget" },
          { id: "total-disbursed", label: "Total Disbursed", value: "₱35,000.00", subtitle: "Confirmed payout amount" },
          { id: "fund-left", label: "Fund Left", value: "₱15,000.00", subtitle: "Remaining from the allocated budget" },
        ],
        totalRecipients: 7,
        allocatedBudget: 50_000,
        totalDisbursed: 35_000,
        fundLeft: 15_000,
      }),
    }));

    render(
      <ReportPreviewModal
        report={payoutReport}
        archivedReasonFilter="all"
        onArchivedReasonChange={vi.fn()}
        archivedStartDate=""
        archivedEndDate=""
        onArchivedDateRangeChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText("Total Recipients")).toBeInTheDocument());
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText("₱50,000.00")).toBeInTheDocument();
    expect(screen.getByText("₱35,000.00")).toBeInTheDocument();
    expect(screen.getByText("₱15,000.00")).toBeInTheDocument();
    expect(screen.queryByText(/^Semester$/i, { selector: "p" })).not.toBeInTheDocument();
  });

  it("renders unclaimed, budget, and remaining-fund KPIs", async () => {
    const payoutReport: ReportCard = {
      ...report,
      title: "Unclaimed SKEAP Payouts",
      description: "Approved scholars whose cash grant is ready for release but has not yet been claimed.",
      href: "/api/admin/reports/export?type=unclaimed_allowances&semester=2026-2027%20First%20Semester",
      reportKey: "unclaimed_allowances",
      semesterOptions: [
        { value: "2026-2027 First Semester", label: "2026-2027 First Semester" },
        { value: "2026-2027 Second Semester", label: "2026-2027 Second Semester (Current)" },
      ],
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ...previewPayload(),
        title: payoutReport.title,
        summaryMetrics: [
          { id: "unclaimed-scholars", label: "Unclaimed Scholars", value: 45, subtitle: "Scholars with unclaimed payouts" },
          { id: "allocated-budget", label: "Allocated Budget", value: "₱1,000,000.00", subtitle: "Current semester budget" },
          { id: "total-unclaimed", label: "Total Unclaimed Amount", value: "₱225,000.00", subtitle: "Amount awaiting claim" },
          { id: "fund-left", label: "Fund Left", value: "₱985,000.00", subtitle: "Remaining from the allocated budget" },
        ],
        unclaimedCount: 45,
        totalUnclaimedAmount: 225_000,
        allocatedBudget: 1_000_000,
        fundLeft: 985_000,
      }),
    }));

    render(
      <ReportPreviewModal
        report={payoutReport}
        archivedReasonFilter="all"
        onArchivedReasonChange={vi.fn()}
        archivedStartDate=""
        archivedEndDate=""
        onArchivedDateRangeChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText("Unclaimed Scholars")).toBeInTheDocument());
    expect(screen.getByText("45")).toBeInTheDocument();
    expect(screen.getByText("₱1,000,000.00")).toBeInTheDocument();
    expect(screen.getByText("₱225,000.00")).toBeInTheDocument();
    expect(screen.getByText("₱985,000.00")).toBeInTheDocument();
    expect(screen.queryByText(/uncommitted after unclaimed payouts/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Claimed Amount")).not.toBeInTheDocument();
    expect(screen.getByText("Unclaimed Scholars").closest("div.grid")).toHaveClass(
      "lg:grid-cols-4",
      "bg-slate-50/70",
    );
    expect(screen.queryByText(/^Semester$/i, { selector: "p" })).not.toBeInTheDocument();
  });

  it("uses the selected semester for both preview refreshes and workbook downloads", async () => {
    const payoutReport: ReportCard = {
      ...report,
      title: "Unclaimed SKEAP Payouts",
      description: "Selected-semester unclaimed payouts",
      href: "/api/admin/reports/export?type=unclaimed_allowances&semester=2026-2027%20First%20Semester",
      reportKey: "unclaimed_allowances",
      reportType: "SKEAP_FINANCIAL",
      semesterOptions: [
        { value: "2026-2027 First Semester", label: "2026-2027 First Semester" },
        { value: "2026-2027 Second Semester", label: "2026-2027 Second Semester (Current)" },
      ],
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => previewPayload(),
    });
    vi.stubGlobal("fetch", fetchMock);
    mocks.downloadReport.mockResolvedValue(undefined);

    render(
      <ReportPreviewModal
        report={payoutReport}
        archivedReasonFilter="all"
        onArchivedReasonChange={vi.fn()}
        archivedStartDate=""
        archivedEndDate=""
        onArchivedDateRangeChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Filter report by semester"), {
      target: { value: "2026-2027 Second Semester" },
    });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenLastCalledWith(
        expect.stringContaining("semester=2026-2027+Second+Semester"),
        expect.objectContaining({ cache: "no-store" }),
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "Download .XLSX" }));
    await waitFor(() => expect(mocks.downloadReport).toHaveBeenCalledWith(expect.objectContaining({
      params: expect.objectContaining({ semester: "2026-2027 Second Semester" }),
    })));
  });

  it("syncs the archive reason filter to preview requests and the full download", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => previewPayload(),
    });
    vi.stubGlobal("fetch", fetchMock);
    mocks.downloadReport.mockResolvedValue(undefined);
    function Harness() {
      const [reason, setReason] = useState("all");
      return (
        <ReportPreviewModal
          report={report}
          archivedReasonFilter={reason}
          onArchivedReasonChange={setReason}
          archivedStartDate=""
          archivedEndDate=""
          onArchivedDateRangeChange={vi.fn()}
          onClose={vi.fn()}
        />
      );
    }

    render(<Harness />);

    await waitFor(() => expect(screen.getByText("Resident One")).toBeInTheDocument());
    expect(screen.getByText("2026-2027 First Semester")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Filter by archive reason"), {
      target: { value: "deceased" },
    });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenLastCalledWith(
        expect.stringContaining("archiveReason=deceased"),
        expect.objectContaining({ cache: "no-store" }),
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "Download .XLSX" }));
    await waitFor(() => expect(mocks.downloadReport).toHaveBeenCalledWith(expect.objectContaining({
      href: report.href,
      params: expect.objectContaining({ archiveReason: "deceased" }),
    })));
  });
});
