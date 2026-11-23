import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { ensureProfile } from "@/lib/auth";
import { logAuditEvent } from "@/lib/audit/logger";
import { buildAccountingPayrollWorkbook } from "@/lib/accounting/payroll-workbook";
import {
  buildReportDataset,
  isReportKey,
  ReportDatasetError,
} from "@/lib/report-dataset";
import { buildOfficialSkWorkbook } from "@/lib/reports/official-excel-template";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

function getFilename(title: string, reportType: string, filters: Record<string, string>) {
  if (reportType === "skeap_financial" || reportType === "cash_disbursement_receipts" || reportType === "unclaimed_allowances") {
    const semester = filters.semester ?? "semester";
    const semesterSlug = semester.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "");
    const prefix = reportType === "cash_disbursement_receipts"
      ? "SKEAP-Disbursed-Payouts"
      : reportType === "unclaimed_allowances"
        ? "SKEAP-Unclaimed-Payouts"
        : "SKEAP-PAYROLL";
    return `${prefix}-${semesterSlug || "semester"}.xlsx`;
  }
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug}-${new Date().getFullYear()}.xlsx`;
}

function getFilters(searchParams: URLSearchParams) {
  const filters: Record<string, string> = {};
  searchParams.forEach((value, key) => {
    if (key !== "type" && key !== "format") filters[key] = value;
  });
  return filters;
}

function getReportSubtitle(reportType: string, filters: Record<string, string>, note?: string) {
  if (note) return note;
  if (reportType === "full_kk_census") return "All approved KK profiling records";
  if (reportType === "in_school_registry") return "Approved profiles classified as in-school youth";
  if (reportType === "out_of_school_registry") return "Approved profiles classified as out-of-school youth";
  if (reportType === "sk_registered_voters") return "Approved profiles registered as SK voters";
  if (filters.semester) return `Semester: ${filters.semester}`;
  return "Official Barangay Pico report";
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = await ensureProfile(user);
  if (!admin || (admin.role !== Role.SK_OFFICIAL && admin.role !== Role.SUPER_ADMIN)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = request.nextUrl;
  const reportKey = searchParams.get("type") ?? "";
  if (!isReportKey(reportKey)) {
    return NextResponse.json({ error: "Choose a valid report type." }, { status: 400 });
  }
  const filters = getFilters(searchParams);

  try {
    const dataset = await buildReportDataset(reportKey, filters);
    const generatedAt = new Date();
    const payrollReportType = reportKey === "cash_disbursement_receipts"
      ? "disbursed"
      : reportKey === "unclaimed_allowances"
        ? "unclaimed"
        : reportKey === "skeap_financial"
          ? "masterlist"
          : null;
    const workbook = payrollReportType
      ? await buildAccountingPayrollWorkbook({
          reportType: payrollReportType,
          semesterLabel: dataset.semesterLabel ?? filters.semester ?? "Semester not specified",
          summary: {
            allocatedBudget: dataset.allocatedBudget,
            totalDisbursed: dataset.totalDisbursed,
            totalUnclaimed: dataset.totalUnclaimedAmount,
            fundLeft: dataset.fundLeft,
          },
          rows: dataset.rows.map((row) => ({
            name: row.name,
            position: row.position,
            amount: row.total ?? row.netAmountDue ?? row.incentiveA,
          })),
        })
      : buildOfficialSkWorkbook(dataset, {
          generatedAt,
          subtitle: getReportSubtitle(reportKey, filters, dataset.note),
        });

    logAuditEvent({
      actorId: admin.id,
      actorEmail: admin.email,
      action: "RECORDS_EXPORTED",
      resource: reportKey,
      metadata: { reportKey, recordCount: dataset.totalCount, filters },
    });

    const buffer = await workbook.xlsx.writeBuffer();
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${getFilename(dataset.title, reportKey, filters)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof ReportDatasetError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("Failed to generate admin report workbook:", error);
    return NextResponse.json({ error: "Unable to generate this report." }, { status: 500 });
  }
}
