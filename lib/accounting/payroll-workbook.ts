import "server-only";

import ExcelJS from "exceljs";
import path from "node:path";

export type AccountingPayrollReportType = "masterlist" | "disbursed" | "unclaimed";

export type AccountingPayrollSummary = {
  allocatedBudget: unknown;
  totalDisbursed: unknown;
  totalUnclaimed: unknown;
  fundLeft: unknown;
};

export type AccountingPayrollRow = {
  name: unknown;
  amount: unknown;
  position?: unknown;
};

type AccountingPayrollWorkbookOptions = {
  reportType: AccountingPayrollReportType;
  semesterLabel: string;
  summary: AccountingPayrollSummary;
  rows: AccountingPayrollRow[];
};

const CURRENCY_NUMBER_FORMAT = '"₱"#,##0.00';
const CURRENCY_FORMATTER = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const REPORT_TITLES: Record<AccountingPayrollReportType, string> = {
  masterlist: "SKEAP FINANCIAL MASTERLIST",
  disbursed: "DISBURSED SKEAP PAYOUTS",
  unclaimed: "UNCLAIMED SKEAP PAYOUTS",
};
const WORKSHEET_NAMES: Record<AccountingPayrollReportType, string> = {
  masterlist: "SKEAP Financial Masterlist",
  disbursed: "Disbursed SKEAP Payouts",
  unclaimed: "Unclaimed SKEAP Payouts",
};

export function toCurrencyNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const cleaned = Number(value.replace(/[^0-9.-]+/g, ""));
    return Number.isFinite(cleaned) ? cleaned : 0;
  }
  if (
    value &&
    typeof value === "object" &&
    "toNumber" in value &&
    typeof value.toNumber === "function"
  ) {
    const converted = value.toNumber();
    return Number.isFinite(converted) ? converted : 0;
  }
  if (typeof value === "symbol") return 0;
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toPayrollText(value: unknown, fallback: string): string {
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  return text || fallback;
}

function getReportTotal(rows: AccountingPayrollRow[]) {
  return rows.reduce((total, row) => total + toCurrencyNumber(row.amount), 0);
}

function findTemplateRows(worksheet: ExcelJS.Worksheet) {
  let totalRowIndex = 0;
  let headerRowIndex = 0;
  worksheet.eachRow((row) => {
    if (row.getCell(2).text.trim().toUpperCase() === "TOTAL" && totalRowIndex === 0) {
      totalRowIndex = row.number;
    }
  });
  if (totalRowIndex === 0) {
    throw new Error("The payroll template is missing its TOTAL row.");
  }

  for (let rowIndex = 1; rowIndex < totalRowIndex; rowIndex += 1) {
    const row = worksheet.getRow(rowIndex);
    if (
      row.getCell(1).text.trim().toUpperCase() === "NO." &&
      row.getCell(2).text.trim().toUpperCase() === "NAME"
    ) {
      headerRowIndex = rowIndex;
    }
  }
  if (headerRowIndex === 0) {
    throw new Error("The payroll template is missing its scholar table header.");
  }

  return { headerRowIndex, totalRowIndex };
}

export async function buildAccountingPayrollWorkbook({
  reportType,
  semesterLabel,
  summary,
  rows,
}: AccountingPayrollWorkbookOptions) {
  const templatePath = path.join(process.cwd(), "public", "SKEAP-PAYROLL-2026.xlsx");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(templatePath);

  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw new Error("The payroll template has no worksheet.");
  worksheet.name = WORKSHEET_NAMES[reportType];
  worksheet.getCell("A2").value = REPORT_TITLES[reportType];
  worksheet.getCell("A3").value =
    `SANGGUNIANG KABATAAN EDUCATIONAL ASSISTANCE PROGRAM • ${toPayrollText(semesterLabel, "Semester not specified")}`;

  workbook.creator = "SKonnect";
  workbook.title = REPORT_TITLES[reportType];
  workbook.subject = toPayrollText(semesterLabel, "Semester not specified");
  workbook.description = [
    `Allocated Budget: ${CURRENCY_FORMATTER.format(toCurrencyNumber(summary.allocatedBudget))}`,
    `Total Disbursed: ${CURRENCY_FORMATTER.format(toCurrencyNumber(summary.totalDisbursed))}`,
    `Total Unclaimed: ${CURRENCY_FORMATTER.format(toCurrencyNumber(summary.totalUnclaimed))}`,
    `Fund Left: ${CURRENCY_FORMATTER.format(toCurrencyNumber(summary.fundLeft))}`,
  ].join(" | ");

  const { headerRowIndex, totalRowIndex } = findTemplateRows(worksheet);
  const startRow = headerRowIndex + 1;
  const availableDataRows = totalRowIndex - startRow;
  if (availableDataRows < 1) {
    throw new Error("The payroll template is missing its scholar data rows.");
  }

  const additionalRows = Math.max(0, rows.length - availableDataRows);
  if (additionalRows > 0) {
    worksheet.duplicateRow(totalRowIndex - 1, additionalRows, true);
  }

  for (const columnNumber of [4, 5, 6, 7, 8]) {
    worksheet.getColumn(columnNumber).numFmt = CURRENCY_NUMBER_FORMAT;
  }
  rows.forEach((payrollRow, index) => {
    const rowIndex = startRow + index;
    const amount = toCurrencyNumber(payrollRow.amount);
    worksheet.getCell(rowIndex, 1).value = index + 1;
    worksheet.getCell(rowIndex, 2).value = toPayrollText(payrollRow.name, "—");
    worksheet.getCell(rowIndex, 3).value = toPayrollText(payrollRow.position, "Scholar");

    for (const columnNumber of [4, 7, 8]) {
      const amountCell = worksheet.getCell(rowIndex, columnNumber);
      amountCell.value = amount;
      amountCell.numFmt = CURRENCY_NUMBER_FORMAT;
    }
    for (const columnNumber of [5, 6]) {
      const amountCell = worksheet.getCell(rowIndex, columnNumber);
      amountCell.value = null;
      amountCell.numFmt = CURRENCY_NUMBER_FORMAT;
    }
  });

  const totalRow = totalRowIndex + additionalRows;
  const totalAmount = getReportTotal(rows);
  for (const columnNumber of [7, 8]) {
    const totalCell = worksheet.getCell(totalRow, columnNumber);
    totalCell.value = totalAmount;
    totalCell.numFmt = CURRENCY_NUMBER_FORMAT;
  }

  return workbook;
}
