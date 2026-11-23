import { NextResponse } from "next/server";
import { AccountingPayoutStatus, GranteeStatus, Prisma, Role, SubmissionStatus } from "@prisma/client";
import { ensureProfile } from "@/lib/auth";
import {
  buildAccountingPayrollWorkbook,
  toCurrencyNumber,
} from "@/lib/accounting/payroll-workbook";
import { formatPayrollGranteeName } from "@/lib/accounting-payroll";
import { getSemesterAccountingSnapshot } from "@/lib/accounting/semester-summary";
import { logAuditEvent } from "@/lib/audit/logger";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import { createCsvResponse, parseReportDateRange, parseReportFormat } from "@/lib/report-export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
const PHP_CURRENCY_FORMATTER = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function noStoreJson(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "no-store");
  return NextResponse.json(body, { ...init, headers });
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return noStoreJson({ error: "Unauthorized" }, { status: 401 });

  const admin = await ensureProfile(user);
  if (!admin || (admin.role !== Role.SK_OFFICIAL && admin.role !== Role.SUPER_ADMIN)) {
    return noStoreJson({ error: "Forbidden" }, { status: 403 });
  }

  const searchParams = new URL(request.url).searchParams;
  const semesterId = searchParams.get("semesterId")?.trim();
  const semesterName = searchParams.get("semester")?.trim();
  const reportType = searchParams.get("reportType") ?? "master_payroll";
  const payoutStatus = searchParams.get("payoutStatus");
  const submissionStatus = searchParams.get("submissionStatus");
  const search = searchParams.get("search")?.trim() ?? "";
  const format = parseReportFormat(searchParams.get("format"));
  const dateRange = parseReportDateRange(searchParams);
  if (!format) return noStoreJson({ error: "Format must be xlsx or csv." }, { status: 400 });
  if (dateRange.error) return noStoreJson({ error: dateRange.error }, { status: 400 });

  if (!["current_view", "master_payroll", "pending_payouts", "received_payouts", "unclaimed_payouts"].includes(reportType)) {
    return noStoreJson({ error: "Invalid payroll report type." }, { status: 400 });
  }
  if (!semesterId && !semesterName) {
    return noStoreJson({ error: "A semester is required." }, { status: 400 });
  }
  if (payoutStatus && !["pending", "received"].includes(payoutStatus)) {
    return noStoreJson({ error: "Invalid payout status filter." }, { status: 400 });
  }
  if (
    submissionStatus &&
    (reportType !== "current_view" || !["submitted", "not_submitted"].includes(submissionStatus))
  ) {
    return noStoreJson({ error: "Invalid submission status filter." }, { status: 400 });
  }

  try {
    const semesterRecord = semesterId
      ? await prisma.semester.findUnique({
          where: { id: semesterId },
          select: { name: true },
        })
      : null;
    const selectedSemester = (semesterRecord?.name ?? semesterName ?? semesterId ?? "")
      .replace(/\s*\(Current\)$/i, "")
      .trim();

    if (!selectedSemester) {
      return noStoreJson({ error: "A valid semester is required." }, { status: 400 });
    }

    const semesterSubmissionFilter = {
      semester: { equals: selectedSemester, mode: "insensitive" as const },
    };
    const submittedSemesterFilter = {
      ...semesterSubmissionFilter,
      status: {
        notIn: [SubmissionStatus.REJECTED, SubmissionStatus.RETURNED_FOR_EDIT],
      },
    };
    const currentView = reportType === "current_view";
    const where: Prisma.GranteeWhereInput = {
      status: { in: [GranteeStatus.ACTIVE, GranteeStatus.PROBATIONARY] },
      user: {
        is: {
          isActive: true,
          role: Role.GRANTEE,
        },
      },
      ...(currentView
        ? submissionStatus === "submitted"
          ? { submissions: { some: submittedSemesterFilter } }
          : submissionStatus === "not_submitted"
            ? { NOT: { submissions: { some: submittedSemesterFilter } } }
            : {}
        : {}),
      ...(reportType !== "received_payouts" && (dateRange.startDate || dateRange.endDateExclusive)
        ? {
            dateEnrolled: {
              ...(dateRange.startDate ? { gte: dateRange.startDate } : {}),
              ...(dateRange.endDateExclusive ? { lt: dateRange.endDateExclusive } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            user: {
              is: {
                fullName: { contains: search, mode: Prisma.QueryMode.insensitive },
              },
            },
          }
        : {}),
    };

    const effectivePayoutStatus =
      currentView
        ? payoutStatus
        : reportType === "pending_payouts"
          ? "pending"
          : reportType === "received_payouts"
            ? "received"
            : reportType === "unclaimed_payouts"
              ? "unclaimed"
            : undefined;
    if (effectivePayoutStatus === "unclaimed") {
      where.payout = {
        is: {
          status: AccountingPayoutStatus.DISBURSED_UNCONFIRMED,
          semester: selectedSemester,
          disbursedAt: { not: null },
          claimedAt: null,
        },
      };
    } else if (effectivePayoutStatus === "received") {
      where.payout = {
        is: {
          semester: { equals: selectedSemester, mode: Prisma.QueryMode.insensitive },
          disbursedAt: {
            not: null,
            ...(dateRange.startDate ? { gte: dateRange.startDate } : {}),
            ...(dateRange.endDateExclusive ? { lt: dateRange.endDateExclusive } : {}),
          },
        },
      };
    } else if (effectivePayoutStatus === "pending") {
      where.OR = [
        { payout: { is: null } },
        {
          payout: {
            is: {
              semester: { equals: selectedSemester, mode: Prisma.QueryMode.insensitive },
              disbursedAt: null,
            },
          },
        },
      ];
    }

    const grantees = await prisma.grantee.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      select: {
        user: {
          select: {
            fullName: true,
            kkProfile: {
              select: {
                lastName: true,
                firstName: true,
                middleName: true,
              },
            },
          },
        },
        submissions: {
          where: semesterSubmissionFilter,
          orderBy: { submittedAt: "desc" },
          take: 1,
          select: { semester: true, status: true, submittedAt: true },
        },
        payout: { select: { amount: true, status: true, disbursedAt: true, claimedAt: true } },
      },
    });

    if (grantees.length === 0) {
      return noStoreJson(
        { error: "No grantee records match the selected report filters." },
        { status: 404 },
      );
    }

    const reportRows = grantees.map((grantee) => ({
      name: formatPayrollGranteeName(grantee.user.kkProfile, grantee.user.fullName),
      status: grantee.payout?.status === "CONFIRMED"
        ? "Confirmed"
        : grantee.payout?.status === "DISBURSED_UNCONFIRMED"
          ? "Awaiting Confirmation"
          : "Pending",
      semester: grantee.submissions[0]?.semester ?? selectedSemester,
      submittedAt: grantee.submissions[0]?.submittedAt?.toISOString() ?? "—",
      grantAmount: reportType === "received_payouts" || reportType === "unclaimed_payouts"
        ? toCurrencyNumber(grantee.payout?.amount)
        : 5000,
      disbursedAt: grantee.payout?.disbursedAt?.toISOString() ?? "—",
      claimedAt: grantee.payout?.claimedAt?.toISOString() ?? "—",
    }));

    const semesterSlug =
      selectedSemester.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "semester";

    const filename = currentView
      ? `SKEAP-PAYROLL-${semesterSlug}-Current-View.xlsx`
      : reportType === "pending_payouts"
        ? `SKEAP-Pending-Payouts-${semesterSlug}.xlsx`
        : reportType === "received_payouts"
          ? `SKEAP-Disbursed-Payouts-${semesterSlug}.xlsx`
            : reportType === "unclaimed_payouts"
              ? `SKEAP-Unclaimed-Allowances-${semesterSlug}.xlsx`
          : `SKEAP-PAYROLL-${semesterSlug}.xlsx`;
    logAuditEvent({
      actorId: admin.id,
      actorEmail: admin.email,
      action: "RECORDS_EXPORTED",
      resource: "accounting-payroll",
      metadata: {
        recordCount: reportRows.length,
        filters: {
          semester: selectedSemester,
          reportType,
          payoutStatus: effectivePayoutStatus,
          submissionStatus: currentView ? submissionStatus ?? "all" : undefined,
          search: search || undefined,
          startDate: dateRange.startDate?.toISOString() ?? null,
          endDate: dateRange.endDateExclusive?.toISOString() ?? null,
        },
      },
    });

    if (format === "csv") {
      return createCsvResponse(
        reportRows.map((row) => ({
          ...row,
          grantAmount: PHP_CURRENCY_FORMATTER.format(row.grantAmount),
        })),
        [
          { header: "Name", key: "name" },
          { header: "Status", key: "status" },
          { header: "Semester", key: "semester" },
          { header: "Grant Amount", key: "grantAmount" },
          { header: "Disbursed At", key: "disbursedAt" },
          { header: "Claimed At", key: "claimedAt" },
        ],
        filename,
      );
    }

    const accountingSnapshot = await getSemesterAccountingSnapshot(selectedSemester);
    const workbook = await buildAccountingPayrollWorkbook({
      reportType: reportType === "received_payouts"
        ? "disbursed"
        : reportType === "unclaimed_payouts"
          ? "unclaimed"
          : "masterlist",
      semesterLabel: selectedSemester,
      summary: accountingSnapshot.summary,
      rows: reportRows.map((row) => ({
        name: row.name,
        position: "Scholar",
        amount: row.grantAmount,
      })),
    });
    const buffer = await workbook.xlsx.writeBuffer();
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("/api/admin/accounting/export error:", error);
    return noStoreJson({ error: "Unable to export the payroll workbook." }, { status: 500 });
  }
}
