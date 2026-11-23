import { describe, expect, it } from "vitest";
import { buildOfficialSkWorkbook } from "@/lib/reports/official-excel-template";
import type { ReportDataset } from "@/lib/report-dataset";

describe("official SK Excel report template", () => {
  it("adds the letterhead, embedded logos, wrapped data rows, and signatory to dynamic reports", () => {
    const dataset: ReportDataset = {
      title: "Full KK Census Masterlist",
      columns: [
        { header: "Name", key: "name", width: 20 },
        { header: "Email", key: "email", width: 15 },
        { header: "Age Group", key: "ageGroup", width: 12 },
        { header: "Work Status", key: "workStatus", width: 12 },
        { header: "Classification", key: "classification", width: 20 },
        { header: "Submitted Date", key: "submittedAt", width: 20 },
      ],
      rows: [{
        name: "Resident One",
        email: `${"long-address".repeat(8)}@example.com`,
        ageGroup: "Core Youth (18–24)",
        workStatus: "Self-employed",
        classification: "In school Youth",
        submittedAt: new Date("2026-01-01T00:00:00.000Z"),
      }],
      summary: [],
      totalCount: 1,
    };

    const workbook = buildOfficialSkWorkbook(dataset, {
      generatedAt: new Date("2026-11-23T00:00:00.000Z"),
      subtitle: "All approved KK profiling records",
    });
    const worksheet = workbook.worksheets[0];

    expect(worksheet.getCell("B1").value).toBe("Republic of the Philippines");
    expect(worksheet.getCell("B1").font).toMatchObject({
      bold: false,
      color: { argb: "FF000000" },
    });
    expect(worksheet.getCell("B2").font).toMatchObject({
      bold: false,
      color: { argb: "FF000000" },
    });
    expect(worksheet.getCell("B3").font).toMatchObject({
      bold: true,
      color: { argb: "FF000000" },
    });
    expect(worksheet.getCell("B4").font).toMatchObject({
      bold: true,
      color: { argb: "FF000000" },
    });
    expect(worksheet.getCell("B5").value).toBe("OFFICE OF THE SANGGUNIANG KABATAAN");
    expect(worksheet.getCell("B5").font).toMatchObject({
      bold: true,
      color: { argb: "FFCC0000" },
    });
    expect(worksheet.getCell("A7").value).toBe("FULL KK CENSUS MASTERLIST");
    expect(worksheet.getCell("A8").value).toContain("All approved KK profiling records");
    expect(worksheet.getColumn(2).width).toBe(34);
    expect(worksheet.getColumn(3).width).toBe(22);
    expect(worksheet.getColumn(5).width).toBe(22);
    expect(worksheet.getCell("A10").value).toBe("Name");
    expect(worksheet.getCell("F10").fill).toMatchObject({
      fgColor: { argb: "FF0F2942" },
    });
    expect(worksheet.getRow(11).height).toBeGreaterThan(24);
    expect(worksheet.getImages()).toHaveLength(3);
    expect(worksheet.getCell("A13").value).toBeNull();
    expect(worksheet.getCell("E13").value).toBe("Approved by:");
    expect(worksheet.getRow(14).height).toBe(18);
    expect(worksheet.getRow(15).height).toBe(18);
    expect(worksheet.getCell("E14").border).toEqual({});
    expect(worksheet.getCell("E15").border).toEqual({});
    expect(worksheet.getCell("E16").value).toBe("GABE C. HILARIO");
    expect(worksheet.getCell("E16").font.bold).toBe(true);
    expect(worksheet.getCell("E16").border).toEqual({
      top: { style: "thin", color: { argb: "FF000000" } },
    });
    expect(worksheet.getCell("E17").value).toBe("SK Chairperson");
    expect(worksheet.pageSetup.printTitlesRow).toBe("10:10");
    expect(worksheet.headerFooter.oddFooter).toBe(
      "&LGenerated via SKonnect • Barangay Pico, La Trinidad&RPage &P of &N",
    );
    expect(worksheet.pageSetup).toMatchObject({
      orientation: "landscape",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    });
  });

  it("adds a financial summary block below payout tables", () => {
    const workbook = buildOfficialSkWorkbook({
      title: "Disbursed SKEAP Payouts",
      columns: [
        { header: "No.", key: "no" },
        { header: "Name", key: "name" },
        { header: "Position", key: "position" },
        { header: "Incentives", key: "incentiveA", numFmt: '"₱"#,##0.00' },
        { header: "Incentives", key: "incentiveB", numFmt: '"₱"#,##0.00' },
        { header: "Incentives", key: "incentiveC", numFmt: '"₱"#,##0.00' },
        { header: "Total", key: "total", numFmt: '"₱"#,##0.00' },
        { header: "Net Amount Due", key: "netAmountDue", numFmt: '"₱"#,##0.00' },
        { header: "Signature of Recipient", key: "signature" },
      ],
      rows: [{
        no: 1,
        name: "Scholar One",
        position: "Scholar",
        incentiveA: 5_000,
        incentiveB: null,
        incentiveC: null,
        total: 5_000,
        netAmountDue: 5_000,
        signature: null,
      }],
      grandTotalRow: {
        no: null,
        name: "TOTAL",
        position: null,
        incentiveA: null,
        incentiveB: null,
        incentiveC: null,
        total: 5_000,
        netAmountDue: 5_000,
        signature: null,
      },
      summary: [],
      totalCount: 1,
      totalRecipients: 7,
      allocatedBudget: 50_000,
      totalDisbursed: 35_000,
      fundLeft: 15_000,
    });
    const worksheet = workbook.worksheets[0];

    expect(worksheet.getCell("D11").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("G11").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("H11").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("D12").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("G12").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("H12").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("A14").value).toBe("FINANCIAL SUMMARY");
    expect(worksheet.getCell("A15").value).toBe("Total Recipients");
    expect(worksheet.getCell("E15").value).toBe(7);
    expect(worksheet.getCell("A16").value).toBe("Allocated Budget");
    expect(worksheet.getCell("E16").value).toBe(50_000);
    expect(worksheet.getCell("A17").value).toBe("Total Disbursed");
    expect(worksheet.getCell("E17").value).toBe(35_000);
    expect(worksheet.getCell("A18").value).toBe("Fund Left");
    expect(worksheet.getCell("E18").value).toBe(15_000);
    expect(worksheet.getCell("E15").numFmt).toBe("#,##0");
    expect(worksheet.getCell("E16").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("E17").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("E18").numFmt).toBe('"₱"#,##0.00');
  });

  it("exports the unclaimed payout, allocated budget, and fund-left summary values", () => {
    const workbook = buildOfficialSkWorkbook({
      title: "Unclaimed SKEAP Payouts",
      columns: [
        { header: "No.", key: "no" },
        { header: "Name", key: "name" },
        { header: "Position", key: "position" },
        { header: "Incentives", key: "incentiveA" },
        { header: "Incentives", key: "incentiveB" },
        { header: "Incentives", key: "incentiveC" },
        { header: "Total", key: "total" },
        { header: "Net Amount Due", key: "netAmountDue" },
        { header: "Signature of Recipient", key: "signature" },
      ],
      rows: [{
        no: 1,
        name: "Scholar One",
        position: "Scholar",
        incentiveA: 5_000,
        incentiveB: null,
        incentiveC: null,
        total: 5_000,
        netAmountDue: 5_000,
        signature: null,
      }],
      summary: [],
      totalCount: 3,
      unclaimedCount: 3,
      allocatedBudget: 50_000,
      totalUnclaimedAmount: 15_000,
      fundLeft: 30_000,
    });
    const worksheet = workbook.worksheets[0];

    expect(worksheet.getCell("A13").value).toBe("FINANCIAL SUMMARY");
    expect(worksheet.getCell("A14").value).toBe("Unclaimed Scholars");
    expect(worksheet.getCell("E14").value).toBe(3);
    expect(worksheet.getCell("A15").value).toBe("Allocated Budget");
    expect(worksheet.getCell("E15").value).toBe(50_000);
    expect(worksheet.getCell("A16").value).toBe("Total Unclaimed Amount");
    expect(worksheet.getCell("E16").value).toBe(15_000);
    expect(worksheet.getCell("A17").value).toBe("Fund Left");
    expect(worksheet.getCell("E17").value).toBe(30_000);
    expect(worksheet.getCell("A18").value).toBeNull();
  });
});
