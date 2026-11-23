import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  buildAccountingPayrollWorkbook,
  toCurrencyNumber,
} from "@/lib/accounting/payroll-workbook";

describe("Accounting payroll workbook", () => {
  it("coerces currency values into finite JavaScript numbers", () => {
    expect(toCurrencyNumber(5000)).toBe(5000);
    expect(toCurrencyNumber("₱5,000.25")).toBe(5000.25);
    expect(toCurrencyNumber({ toNumber: () => 125.5 })).toBe(125.5);
    expect(toCurrencyNumber(Number.POSITIVE_INFINITY)).toBe(0);
    expect(toCurrencyNumber("not a number")).toBe(0);
    expect(toCurrencyNumber(null)).toBe(0);
  });

  it("preserves the COA payroll layout and writes numeric, two-decimal totals", async () => {
    const workbook = await buildAccountingPayrollWorkbook({
      reportType: "unclaimed",
      semesterLabel: "First Semester 2026–2027",
      summary: {
        allocatedBudget: 50_000,
        totalDisbursed: 20_000,
        totalUnclaimed: 5_012.5,
        fundLeft: 30_000,
      },
      rows: [
        { name: "Scholar One", amount: "₱5,000.00" },
        { name: null, amount: { toNumber: () => 12.5 } },
        { name: "Scholar Three", amount: "invalid" },
      ],
    });

    const worksheet = workbook.worksheets[0];
    expect(worksheet.name).toBe("Unclaimed SKEAP Payouts");
    expect(worksheet.getCell("A2").value).toBe("UNCLAIMED SKEAP PAYOUTS");
    expect(worksheet.getCell("A3").value).toContain("First Semester 2026–2027");
    expect(worksheet.getCell("A8").value).toBe(1);
    expect(worksheet.getCell("B9").value).toBe("—");
    expect(worksheet.getCell("C9").value).toBe("Scholar");
    expect(worksheet.getCell("D8").value).toBe(5000);
    expect(worksheet.getCell("D9").value).toBe(12.5);
    expect(worksheet.getCell("D10").value).toBe(0);
    expect(worksheet.getCell("G11").value).toBe(5012.5);
    expect(worksheet.getCell("H11").value).toBe(5012.5);
    for (const column of ["D", "E", "F", "G", "H"]) {
      expect(worksheet.getColumn(column).numFmt).toBe('"₱"#,##0.00');
    }
    expect(worksheet.getCell("A12").text).toContain("Certified");
    expect(worksheet.getCell("A14").text).toBe("GINA E. ATIWON");
    expect(worksheet.getCell("A12").isMerged).toBe(true);

    const output = await workbook.xlsx.writeBuffer();
    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load(output);
    expect(reloaded.worksheets[0].getCell("G11").value).toBe(5012.5);
  });
});
