import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { buildOfficialSkWorkbook } from "@/lib/reports/official-excel-template";
import type { ReportDataset } from "@/lib/report-dataset";

describe("official SK Excel report template", () => {
  it("adds the letterhead, embedded logos, wrapped data rows, and signatory to dynamic reports", async () => {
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
      summaryMetrics: [],
      totalCount: 1,
    };

    const workbook = buildOfficialSkWorkbook(dataset, {
      generatedAt: new Date("2026-11-23T00:00:00.000Z"),
      subtitle: "All approved KK profiling records",
    });
    const worksheet = workbook.worksheets[0];

    expect(worksheet.getCell("A1").value).toBe("Republic of the Philippines");
    expect(worksheet.getCell("A1").font).toMatchObject({
      bold: false,
      color: { argb: "FF000000" },
    });
    expect(worksheet.getCell("A2").font).toMatchObject({
      bold: false,
      color: { argb: "FF000000" },
    });
    expect(worksheet.getCell("A3").font).toMatchObject({
      bold: false,
      color: { argb: "FF000000" },
    });
    expect(worksheet.getCell("A4").font).toMatchObject({
      bold: true,
      color: { argb: "FF000000" },
    });
    expect(worksheet.getCell("A5").value).toBe("OFFICE OF THE SANGGUNIANG KABATAAN");
    expect(worksheet.getCell("A5").font).toMatchObject({
      bold: true,
      color: { argb: "FFCC0000" },
    });
    expect([1, 2, 3, 4, 5].map((row) => worksheet.getRow(row).height)).toEqual([22, 22, 22, 22, 22]);
    for (let row = 1; row <= 5; row += 1) {
      expect(worksheet.getCell(`J${row}`).isMerged).toBe(true);
      expect(worksheet.getCell(`A${row}`).alignment).toMatchObject({
        horizontal: "center",
        vertical: "middle",
      });
    }
    expect(worksheet.getCell("A5").border.bottom).toEqual({
      style: "medium",
      color: { argb: "FF0F172A" },
    });
    expect(worksheet.getCell("J5").border.bottom).toEqual({
      style: "medium",
      color: { argb: "FF0F172A" },
    });
    expect(worksheet.getCell("J6").isMerged).toBe(true);
    expect(worksheet.getCell("A6").value).toBe("FULL KK CENSUS MASTERLIST");
    expect(worksheet.getRow(6).height).toBe(28);
    expect(worksheet.getCell("A6").alignment).toMatchObject({
      horizontal: "center",
      vertical: "bottom",
    });
    expect(worksheet.getCell("A7").value).toContain("All approved KK profiling records");
    expect(worksheet.getRow(7).height).toBe(22);
    expect(worksheet.getCell("A7").alignment).toMatchObject({
      horizontal: "center",
      vertical: "top",
    });
    expect(worksheet.getColumn(2).width).toBe(34);
    expect(worksheet.getColumn(3).width).toBe(22);
    expect(worksheet.getColumn(5).width).toBe(22);
    expect(worksheet.getColumn(8).width).toBe(12);
    expect(worksheet.getColumn(9).width).toBe(12);
    expect(worksheet.getCell("A8").value).toBe("Name");
    expect(worksheet.getRow(8).height).toBe(30);
    expect(worksheet.getCell("F8").fill).toMatchObject({
      fgColor: { argb: "FF0F2942" },
    });
    expect(worksheet.getRow(9).height).toBeGreaterThan(24);
    const images = worksheet.getImages();
    expect(images).toHaveLength(3);
    const columnWidths = Array.from({ length: 10 }, (_, index) =>
      worksheet.getColumn(index + 1).width ?? 12,
    );
    const columnPixels = columnWidths.map((width) => Math.round((width || 10) * 7 + 5));
    const totalTableWidthPx = columnPixels.reduce((sum, width) => sum + width, 0);
    const centerX = totalTableWidthPx / 2;
    const logoSize = 86;
    const expectedLogoXs = [
      Math.max(8, centerX - 165 - 28 - logoSize),
      centerX + 165 + 28,
      centerX + 165 + 28 + logoSize + 16,
    ];
    const imageX = (image: (typeof images)[number]) => {
      const { nativeCol, nativeColOff } = image.range.tl;
      return (
        columnPixels.slice(0, nativeCol).reduce((sum, width) => sum + width, 0) +
        nativeColOff / 9525
      );
    };
    const imageY = (image: (typeof images)[number]) =>
      image.range.tl.nativeRow * (22 * 96 / 72) + image.range.tl.nativeRowOff / 9525;
    images.forEach((image, index) => {
      expect(imageX(image)).toBeCloseTo(expectedLogoXs[index], 1);
      expect(imageY(image)).toBeCloseTo((5 * 22 * 96 / 72 - logoSize) / 2, 4);
      expect(Number.isInteger(image.range.tl.nativeCol)).toBe(true);
      expect(Number.isInteger(image.range.tl.nativeRow)).toBe(true);
      expect(image.range.tl.nativeColOff).toBeGreaterThan(0);
      expect(image.range.tl.nativeRowOff).toBeGreaterThan(0);
    });
    const logoColumns = images.map((image) => image.range.tl.nativeCol);
    expect(logoColumns[0]).toBeLessThan(logoColumns[1]);
    expect(logoColumns[1]).toBeLessThan(logoColumns[2]);
    expect(imageX(images[1])).toBeGreaterThanOrEqual(centerX + 193);
    expect(imageX(images[2]) - imageX(images[1])).toBe(102);
    expect(images.map((image) =>
      (image.range as typeof image.range & { editAs: string }).editAs,
    )).toEqual([
      "oneCell",
      "oneCell",
      "oneCell",
    ]);
    expect(images.map((image) =>
      (image.range as typeof image.range & { ext: { width: number; height: number } }).ext,
    )).toEqual([
      { width: 86, height: 86 },
      { width: 86, height: 86 },
      { width: 86, height: 86 },
    ]);
    const restoredWorkbook = new ExcelJS.Workbook();
    await restoredWorkbook.xlsx.load(await workbook.xlsx.writeBuffer());
    const restoredImages = restoredWorkbook.worksheets[0].getImages();
    const getNativeAnchor = (image: (typeof images)[number]) => ({
      nativeCol: image.range.tl.nativeCol,
      nativeColOff: image.range.tl.nativeColOff,
      nativeRow: image.range.tl.nativeRow,
      nativeRowOff: image.range.tl.nativeRowOff,
    });
    expect(restoredImages.map(getNativeAnchor)).toEqual(images.map(getNativeAnchor));
    expect(worksheet.views[0]).toMatchObject({ state: "frozen", ySplit: 8 });
    expect(worksheet.autoFilter).toMatchObject({
      from: { row: 8, column: 1 },
      to: { row: 8, column: 6 },
    });
    expect(worksheet.getCell("A11").value).toBeNull();
    expect(worksheet.getCell("E11").value).toBe("Approved by:");
    expect(worksheet.getRow(12).height).toBe(18);
    expect(worksheet.getRow(13).height).toBe(18);
    expect(worksheet.getCell("E12").border).toEqual({});
    expect(worksheet.getCell("E13").border).toEqual({});
    expect(worksheet.getCell("E14").value).toBe("GABE C. HILARIO");
    expect(worksheet.getCell("E14").font.bold).toBe(true);
    expect(worksheet.getCell("E14").border).toEqual({
      top: { style: "thin", color: { argb: "FF000000" } },
    });
    expect(worksheet.getCell("E15").value).toBe("SK Chairperson");
    expect(worksheet.pageSetup.printTitlesRow).toBe("8:8");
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

  it("uses natural widths for voter, status, and submitted-date columns", () => {
    const workbook = buildOfficialSkWorkbook({
      title: "KK Census",
      columns: [
        { header: "SK Voter", key: "skVoter", width: 18 },
        { header: "Status", key: "status", width: 25 },
        { header: "Submitted Date", key: "submittedAt", width: 20 },
      ],
      rows: [],
      summaryMetrics: [],
      totalCount: 0,
    });
    const worksheet = workbook.worksheets[0];

    expect(worksheet.getColumn(1).width).toBe(13);
    expect(worksheet.getColumn(2).width).toBe(14);
    expect(worksheet.getColumn(3).width).toBe(16);
  });

  it("extends the letterhead merge and divider through reports wider than ten columns", () => {
    const workbook = buildOfficialSkWorkbook({
      title: "Wide Report",
      columns: Array.from({ length: 12 }, (_, index) => ({
        header: `Column ${index + 1}`,
        key: `column${index + 1}`,
      })),
      rows: [],
      summaryMetrics: [],
      totalCount: 0,
    });
    const worksheet = workbook.worksheets[0];

    expect(worksheet.getCell("L1").isMerged).toBe(true);
    expect(worksheet.getCell("L5").border.bottom).toEqual({
      style: "medium",
      color: { argb: "FF0F172A" },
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
      summaryMetrics: [],
      totalCount: 1,
      totalRecipients: 7,
      allocatedBudget: 50_000,
      totalDisbursed: 35_000,
      fundLeft: 15_000,
    });
    const worksheet = workbook.worksheets[0];

    expect(worksheet.getCell("D10").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("G10").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("H10").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("D11").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("G11").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("H11").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("A12").value).toBe("FINANCIAL SUMMARY");
    expect(worksheet.getCell("A13").value).toBe("Total Recipients");
    expect(worksheet.getCell("E13").value).toBe(7);
    expect(worksheet.getCell("A14").value).toBe("Allocated Budget");
    expect(worksheet.getCell("E14").value).toBe(50_000);
    expect(worksheet.getCell("A15").value).toBe("Total Disbursed");
    expect(worksheet.getCell("E15").value).toBe(35_000);
    expect(worksheet.getCell("A16").value).toBe("Fund Left");
    expect(worksheet.getCell("E16").value).toBe(15_000);
    expect(worksheet.getCell("E13").numFmt).toBe("#,##0");
    expect(worksheet.getCell("E14").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("E15").numFmt).toBe('"₱"#,##0.00');
    expect(worksheet.getCell("E16").numFmt).toBe('"₱"#,##0.00');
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
      summaryMetrics: [],
      totalCount: 3,
      unclaimedCount: 3,
      allocatedBudget: 50_000,
      totalUnclaimedAmount: 15_000,
      fundLeft: 30_000,
    });
    const worksheet = workbook.worksheets[0];

    expect(worksheet.getCell("A11").value).toBe("FINANCIAL SUMMARY");
    expect(worksheet.getCell("A12").value).toBe("Unclaimed Scholars");
    expect(worksheet.getCell("E12").value).toBe(3);
    expect(worksheet.getCell("A13").value).toBe("Allocated Budget");
    expect(worksheet.getCell("E13").value).toBe(50_000);
    expect(worksheet.getCell("A14").value).toBe("Total Unclaimed Amount");
    expect(worksheet.getCell("E14").value).toBe(15_000);
    expect(worksheet.getCell("A15").value).toBe("Fund Left");
    expect(worksheet.getCell("E15").value).toBe(30_000);
    expect(worksheet.getCell("A16").value).toBeNull();
  });
});
