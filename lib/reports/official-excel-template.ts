import "server-only";

import { readFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import type { IAnchor } from "exceljs";
import type { ReportDataset, ReportRow } from "@/lib/report-dataset";

const NAVY = "FF0F2942";
const GRID = "FFD9E2EC";
const STRIPE = "FFF5F8FB";
const HEADER_ROW = 8;
const LETTERHEAD_ROW_HEIGHT = 22;
const DEFAULT_COLUMN_WIDTH = 12;
const colPx = (w: number) => Math.round((w || 10) * 7 + 5);
const EMU_PER_PX = 9525;

const LOGOS = {
  barangay: readFileSync(
    path.join(process.cwd(), "public", "report-assets", "barangay-pico-seal.png"),
  ).toString("base64"),
  sk: readFileSync(path.join(process.cwd(), "public", "report-assets", "sk-logo.png")).toString("base64"),
  bagongPilipinas: readFileSync(
    path.join(process.cwd(), "public", "report-assets", "bagong-pilipinas-logo.png"),
  ).toString("base64"),
};

type OfficialReportOptions = {
  generatedAt?: Date;
  subtitle?: string;
};

function getWorksheetName(title: string) {
  return title.replace(/[\\/*?:[\]]/g, " ").slice(0, 31) || "SK Report";
}

function getCellText(value: unknown) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toLocaleDateString("en-PH");
  return String(value);
}

function estimateRowHeight(values: unknown[], widths: number[]) {
  const maxLines = values.reduce<number>((maximum, value, index) => {
    const text = getCellText(value);
    if (!text) return maximum;
    const charsPerLine = Math.max(8, Math.floor(widths[index] ?? 14));
    const lines = text.split(/\r?\n/).reduce(
      (total, line) => total + Math.max(1, Math.ceil(line.length / charsPerLine)),
      0,
    );
    return Math.max(maximum, lines);
  }, 1);
  return Math.min(400, Math.max(24, maxLines * 15 + 8));
}

function pxToEmuAnchor(
  targetX: number,
  targetY: number,
  colWidths: number[],
  rowHeightPt: number,
): IAnchor {
  let accumulatedPx = 0;
  let nativeCol = colWidths.length;
  let nativeColOff = 0;
  for (let index = 0; index < colWidths.length; index += 1) {
    const columnPx = colPx(colWidths[index]);
    if (accumulatedPx + columnPx > targetX) {
      nativeCol = index;
      nativeColOff = Math.round((targetX - accumulatedPx) * EMU_PER_PX);
      break;
    }
    accumulatedPx += columnPx;
  }
  const rowHeightPx = rowHeightPt * (96 / 72);
  const nativeRow = Math.floor(targetY / rowHeightPx);
  return {
    col: nativeCol,
    row: nativeRow,
    nativeCol,
    nativeColOff,
    nativeRow,
    nativeRowOff: Math.round((targetY - nativeRow * rowHeightPx) * EMU_PER_PX),
  };
}

function addLogo(
  workbook: ExcelJS.Workbook,
  worksheet: ExcelJS.Worksheet,
  base64: string,
  xPx: number,
  yPx: number,
  colWidths: number[],
  rowHeightPt: number,
  size: number,
) {
  const imageId = workbook.addImage({ base64, extension: "png" });
  worksheet.addImage(imageId, {
    tl: pxToEmuAnchor(xPx, yPx, colWidths, rowHeightPt),
    ext: { width: size, height: size },
    editAs: "oneCell",
  });
}

export function applyOfficialSkReportTemplate(
  workbook: ExcelJS.Workbook,
  worksheet: ExcelJS.Worksheet,
  dataset: ReportDataset,
  { generatedAt = new Date(), subtitle }: OfficialReportOptions = {},
) {
  const columnCount = Math.max(dataset.columns.length, 1);
  const layoutColumnCount = Math.max(columnCount, 10);
  const lastColumn = worksheet.getColumn(layoutColumnCount).letter;
  const widths = dataset.columns.map((column, index) => {
    const header = column.header.toLowerCase();
    if (/sk voter/.test(header)) return 13;
    if (/status/.test(header)) return 14;
    if (/submitted date/.test(header)) return 16;
    const contentWidth = /email/.test(header)
      ? 34
      : /age group|classification/.test(header)
        ? 22
        : index === 0 || index >= columnCount - 2
          ? 15
          : 12;
    return Math.max(column.width ?? 14, contentWidth);
  });
  worksheet.columns = dataset.columns.map((column, index) => ({
    key: column.key,
    width: widths[index],
  }));
  for (let columnNumber = columnCount + 1; columnNumber <= layoutColumnCount; columnNumber += 1) {
    worksheet.getColumn(columnNumber).width = DEFAULT_COLUMN_WIDTH;
  }
  const colWidths = Array.from({ length: layoutColumnCount }, (_, index) =>
    worksheet.getColumn(index + 1).width ?? DEFAULT_COLUMN_WIDTH,
  );
  worksheet.properties.defaultRowHeight = 24;

  const headerLines = [
    "Republic of the Philippines",
    "Province of Benguet",
    "Municipality of La Trinidad",
    "BARANGAY PICO",
    "OFFICE OF THE SANGGUNIANG KABATAAN",
  ];
  headerLines.forEach((text, index) => {
    const rowNumber = index + 1;
    worksheet.mergeCells(rowNumber, 1, rowNumber, layoutColumnCount);
    const cell = worksheet.getCell(rowNumber, 1);
    cell.value = text;
    cell.font = {
      name: "Times New Roman",
      size: index >= 3 ? 12 : 11,
      bold: index >= 3,
      color: { argb: index === 4 ? "FFCC0000" : "FF000000" },
    };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    worksheet.getRow(rowNumber).height = LETTERHEAD_ROW_HEIGHT;
  });

  for (let column = 1; column <= layoutColumnCount; column += 1) {
    const cell = worksheet.getCell(5, column);
    cell.border = {
      ...cell.border,
      bottom: { style: "medium", color: { argb: "FF0F172A" } },
    };
  }

  const logoSize = 86;
  const textHalfWidth = 165;
  const sideGap = 28;
  const logoGap = 16;
  const colPixelWidths = colWidths.map(colPx);
  const totalTableWidthPx = colPixelWidths.reduce((sum, width) => sum + width, 0);
  const centerX = totalTableWidthPx / 2;
  const leftLogoX = Math.max(8, centerX - textHalfWidth - sideGap - logoSize);
  const skLogoX = centerX + textHalfWidth + sideGap;
  const bpLogoX = skLogoX + logoSize + logoGap;
  const totalHeaderHeightPx = 5 * LETTERHEAD_ROW_HEIGHT * (96 / 72);
  const topY = Math.max(4, (totalHeaderHeightPx - logoSize) / 2);
  addLogo(
    workbook,
    worksheet,
    LOGOS.barangay,
    leftLogoX,
    topY,
    colWidths,
    LETTERHEAD_ROW_HEIGHT,
    logoSize,
  );
  addLogo(
    workbook,
    worksheet,
    LOGOS.sk,
    skLogoX,
    topY,
    colWidths,
    LETTERHEAD_ROW_HEIGHT,
    logoSize,
  );
  addLogo(
    workbook,
    worksheet,
    LOGOS.bagongPilipinas,
    bpLogoX,
    topY,
    colWidths,
    LETTERHEAD_ROW_HEIGHT,
    logoSize,
  );

  worksheet.mergeCells(`A6:${lastColumn}6`);
  const titleCell = worksheet.getCell("A6");
  titleCell.value = dataset.title.toLocaleUpperCase();
  titleCell.font = { name: "Calibri", size: 14, bold: true, color: { argb: NAVY } };
  titleCell.alignment = { horizontal: "center", vertical: "bottom" };
  worksheet.getRow(6).height = 28;

  worksheet.mergeCells(`A7:${lastColumn}7`);
  const generatedLabel = new Intl.DateTimeFormat("en-PH", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(generatedAt);
  const subtitleCell = worksheet.getCell("A7");
  subtitleCell.value = `${subtitle ?? dataset.note ?? "Official report"} • Generated ${generatedLabel}`;
  subtitleCell.font = { name: "Calibri", size: 10, color: { argb: "FF64748B" } };
  subtitleCell.alignment = { horizontal: "center", vertical: "top", wrapText: true };
  worksheet.getRow(7).height = 22;

  const headerRow = worksheet.getRow(HEADER_ROW);
  dataset.columns.forEach((column, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.value = column.header;
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    cell.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: "FFFFFFFF" } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: NAVY } },
      bottom: { style: "thin", color: { argb: NAVY } },
      left: { style: "thin", color: { argb: "FF37516A" } },
      right: { style: "thin", color: { argb: "FF37516A" } },
    };
    if (column.numFmt) worksheet.getColumn(index + 1).numFmt = column.numFmt;
  });
  headerRow.height = 30;

  const addStyledDataRow = (reportRow: ReportRow, rowNumber: number, isTotal = false) => {
    const values = dataset.columns.map((column) => reportRow[column.key] ?? null);
    const row = worksheet.addRow(values);
    row.height = estimateRowHeight(values, widths);
    row.eachCell({ includeEmpty: true }, (cell, columnIndex) => {
      cell.alignment = {
        horizontal: typeof cell.value === "number" || cell.value instanceof Date ? "center" : "left",
        vertical: "middle",
        wrapText: true,
      };
      cell.border = {
        top: { style: "thin", color: { argb: GRID } },
        bottom: { style: "thin", color: { argb: GRID } },
        left: { style: "thin", color: { argb: GRID } },
        right: { style: "thin", color: { argb: GRID } },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: isTotal ? "FFE8EEF5" : rowNumber % 2 === 0 ? STRIPE : "FFFFFFFF" },
      };
      if (isTotal) cell.font = { bold: true, color: { argb: "FF111827" } };
      const column = dataset.columns[columnIndex - 1];
      if (column?.numFmt) cell.numFmt = column.numFmt;
    });
    return row;
  };

  dataset.rows.forEach((row, index) => addStyledDataRow(row, HEADER_ROW + index + 1));
  if (dataset.grandTotalRow) {
    addStyledDataRow(dataset.grandTotalRow, HEADER_ROW + dataset.rows.length + 1, true);
  }

  const lastDataRow = HEADER_ROW + dataset.rows.length + (dataset.grandTotalRow ? 1 : 0);
  worksheet.autoFilter = {
    from: { row: HEADER_ROW, column: 1 },
    to: { row: HEADER_ROW, column: columnCount },
  };
  worksheet.views = [{ state: "frozen", ySplit: HEADER_ROW }];

  const hasDisbursedSummary =
    dataset.totalRecipients !== undefined &&
    dataset.totalDisbursed !== undefined &&
    dataset.allocatedBudget !== undefined &&
    dataset.fundLeft !== undefined;
  const hasUnclaimedSummary =
    dataset.unclaimedCount !== undefined &&
    dataset.totalUnclaimedAmount !== undefined &&
    dataset.allocatedBudget !== undefined &&
    dataset.fundLeft !== undefined;
  const hasFinancialSummary = hasDisbursedSummary || hasUnclaimedSummary;
  const financialSummaryItems = hasUnclaimedSummary
    ? [
        { label: "Unclaimed Scholars", value: dataset.unclaimedCount },
        { label: "Allocated Budget", value: dataset.allocatedBudget },
        { label: "Total Unclaimed Amount", value: dataset.totalUnclaimedAmount },
        { label: "Fund Left", value: dataset.fundLeft },
      ]
    : [
        { label: "Total Recipients", value: dataset.totalRecipients },
        { label: "Allocated Budget", value: dataset.allocatedBudget },
        { label: "Total Disbursed", value: dataset.totalDisbursed },
        { label: "Fund Left", value: dataset.fundLeft },
      ];
  if (hasFinancialSummary) {
    const summaryTitleRow = lastDataRow + 2;
    worksheet.mergeCells(summaryTitleRow, 1, summaryTitleRow, columnCount);
    const titleCell = worksheet.getCell(summaryTitleRow, 1);
    titleCell.value = "FINANCIAL SUMMARY";
    titleCell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    titleCell.alignment = { horizontal: "left", vertical: "middle" };
    worksheet.getRow(summaryTitleRow).height = 22;

    const labelEndColumn = Math.max(1, Math.floor(columnCount / 2));
    const valueStartColumn = Math.min(columnCount, labelEndColumn + 1);
    financialSummaryItems.forEach(({ label, value }, index) => {
      const rowNumber = summaryTitleRow + index + 1;
      if (1 < labelEndColumn) {
        worksheet.mergeCells(rowNumber, 1, rowNumber, labelEndColumn);
      }
      if (valueStartColumn < columnCount) {
        worksheet.mergeCells(rowNumber, valueStartColumn, rowNumber, columnCount);
      }
      const labelCell = worksheet.getCell(rowNumber, 1);
      labelCell.value = label;
      labelCell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF475569" } };
      labelCell.alignment = { horizontal: "left", vertical: "middle" };
      const valueCell = worksheet.getCell(rowNumber, valueStartColumn);
      valueCell.value = value ?? "Not set";
      valueCell.font = { name: "Calibri", size: 12, bold: true, color: { argb: NAVY } };
      valueCell.alignment = { horizontal: "right", vertical: "middle" };
      if (label !== "Total Recipients" && label !== "Unclaimed Scholars" && typeof value === "number") {
        valueCell.numFmt = '"₱"#,##0.00';
      } else if (typeof value === "number") {
        valueCell.numFmt = "#,##0";
      }
      for (let column = 1; column <= columnCount; column += 1) {
        const cell = worksheet.getCell(rowNumber, column);
        cell.border = {
          top: { style: "thin", color: { argb: GRID } },
          bottom: { style: "thin", color: { argb: GRID } },
          left: { style: "thin", color: { argb: GRID } },
          right: { style: "thin", color: { argb: GRID } },
        };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: index % 2 === 0 ? "FFF1F5F9" : "FFFFFFFF" },
        };
      }
      worksheet.getRow(rowNumber).height = 22;
    });
  }

  const signatoryStartRow = hasFinancialSummary
    ? lastDataRow + financialSummaryItems.length + 4
    : lastDataRow + 2;
  const signatoryRange = { start: Math.max(1, columnCount - 1), end: columnCount };
  const mergeSignatoryRow = (rowNumber: number) => {
    if (signatoryRange.start < signatoryRange.end) {
      worksheet.mergeCells(
        rowNumber,
        signatoryRange.start,
        rowNumber,
        signatoryRange.end,
      );
    }
  };
  const setSignatoryText = (
    rowNumber: number,
    value: string,
    font: Partial<ExcelJS.Font>,
    topBorder?: ExcelJS.Border,
  ) => {
    mergeSignatoryRow(rowNumber);
    for (let column = signatoryRange.start; column <= signatoryRange.end; column += 1) {
      worksheet.getCell(rowNumber, column).border = topBorder ? { top: topBorder } : {};
    }
    const cell = worksheet.getCell(rowNumber, signatoryRange.start);
    cell.value = value;
    cell.font = font;
    cell.alignment = { horizontal: "center", vertical: "middle" };
    worksheet.getRow(rowNumber).height = 18;
  };
  const setBlankSignatureRow = (rowNumber: number) => {
    mergeSignatoryRow(rowNumber);
    for (let column = signatoryRange.start; column <= signatoryRange.end; column += 1) {
      worksheet.getCell(rowNumber, column).border = {};
    }
    worksheet.getRow(rowNumber).height = 18;
  };

  setSignatoryText(signatoryStartRow, "Approved by:", { name: "Calibri", size: 11 });
  setBlankSignatureRow(signatoryStartRow + 1);
  setBlankSignatureRow(signatoryStartRow + 2);
  setSignatoryText(
    signatoryStartRow + 3,
    "GABE C. HILARIO",
    { name: "Calibri", size: 11, bold: true },
    { style: "thin", color: { argb: "FF000000" } },
  );
  setSignatoryText(signatoryStartRow + 4, "SK Chairperson", {
    name: "Calibri",
    size: 10.5,
  });

  worksheet.pageSetup = {
    orientation: "landscape",
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.15, footer: 0.15 },
    printArea: `A1:${lastColumn}${signatoryStartRow + 4}`,
    printTitlesRow: `${HEADER_ROW}:${HEADER_ROW}`,
  };
  worksheet.headerFooter = {
    oddFooter: "&LGenerated via SKonnect • Barangay Pico, La Trinidad&RPage &P of &N",
  };
}

export function buildOfficialSkWorkbook(
  dataset: ReportDataset,
  options: OfficialReportOptions = {},
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SKonnect";
  workbook.created = options.generatedAt ?? new Date();
  const worksheet = workbook.addWorksheet(getWorksheetName(dataset.title));
  applyOfficialSkReportTemplate(workbook, worksheet, dataset, options);
  return workbook;
}
