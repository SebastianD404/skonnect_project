import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  ensureProfile: vi.fn(),
  buildReportDataset: vi.fn(),
  logAuditEvent: vi.fn(),
  buildAccountingPayrollWorkbook: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mocks.getUser } }),
}));
vi.mock("@/lib/auth", () => ({ ensureProfile: mocks.ensureProfile }));
vi.mock("@/lib/audit/logger", () => ({ logAuditEvent: mocks.logAuditEvent }));
vi.mock("@/lib/report-dataset", () => ({
  buildReportDataset: mocks.buildReportDataset,
  isReportKey: (value: string) => [
    "full_kk_census",
    "skeap_financial",
    "cash_disbursement_receipts",
    "unclaimed_allowances",
  ].includes(value),
  ReportDatasetError: class ReportDatasetError extends Error {},
}));
vi.mock("@/lib/accounting/payroll-workbook", () => ({
  buildAccountingPayrollWorkbook: mocks.buildAccountingPayrollWorkbook,
}));

import { NextRequest } from "next/server";
import { GET } from "@/app/api/admin/reports/export/route";

describe("admin report export endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "admin-auth-id" } } });
    mocks.ensureProfile.mockResolvedValue({ id: "admin-1", email: "admin@example.com", role: "SK_OFFICIAL" });
    mocks.logAuditEvent.mockResolvedValue(undefined);
    mocks.buildReportDataset.mockResolvedValue({
      title: "Full KK Census Masterlist",
      columns: [{ header: "Name", key: "name", width: 30 }],
      rows: [{ name: "Resident One" }],
      summaryMetrics: [{
        id: "total-records",
        label: "Total Records",
        value: 1,
        subtitle: "Records matching this report's filters",
      }],
      totalCount: 1,
    });
    mocks.buildAccountingPayrollWorkbook.mockResolvedValue({
      xlsx: { writeBuffer: vi.fn().mockResolvedValue(Buffer.from("xlsx")) },
    });
  });

  it("uses the shared report dataset for the downloadable workbook", async () => {
    const response = await GET(
      new NextRequest("http://localhost/api/admin/reports/export?type=full_kk_census&filter=all_approved"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("spreadsheetml.sheet");
    expect(response.headers.get("Content-Disposition")).toContain("full-kk-census-masterlist");
    expect(mocks.buildReportDataset).toHaveBeenCalledWith(
      "full_kk_census",
      { filter: "all_approved" },
    );
    expect(mocks.logAuditEvent).toHaveBeenCalledWith(expect.objectContaining({
      actorId: "admin-1",
      metadata: expect.objectContaining({ reportKey: "full_kk_census", recordCount: 1 }),
    }));
    expect(await response.arrayBuffer()).toBeInstanceOf(ArrayBuffer);
  });

  it.each([
    ["skeap_financial", "masterlist"],
    ["cash_disbursement_receipts", "disbursed"],
    ["unclaimed_allowances", "unclaimed"],
  ] as const)("uses the Accounting payroll workbook for %s", async (reportKey, expectedType) => {
    mocks.buildReportDataset.mockResolvedValue({
      title: reportKey,
      columns: [],
      rows: [{ name: "Scholar One", position: "Scholar", total: 5000 }],
      summaryMetrics: [],
      totalCount: 1,
      semesterLabel: "First Semester 2026–2027",
      allocatedBudget: 50_000,
      totalDisbursed: 20_000,
      totalUnclaimedAmount: 5_000,
      fundLeft: 30_000,
    });

    const response = await GET(
      new NextRequest(`http://localhost/api/admin/reports/export?type=${reportKey}&semester=First+Semester+2026-2027`),
    );

    expect(response.status).toBe(200);
    expect(mocks.buildAccountingPayrollWorkbook).toHaveBeenCalledWith(expect.objectContaining({
      reportType: expectedType,
      semesterLabel: "First Semester 2026–2027",
      summary: {
        allocatedBudget: 50_000,
        totalDisbursed: 20_000,
        totalUnclaimed: 5_000,
        fundLeft: 30_000,
      },
      rows: [{ name: "Scholar One", position: "Scholar", amount: 5000 }],
    }));
  });
});
