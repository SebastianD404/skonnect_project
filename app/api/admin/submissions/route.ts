import { Prisma, Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { ensureProfile } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import { getAcademicTermScheduleState } from "@/lib/academic-term-schedule";
import { DEFAULT_ADMIN_TABLE_PAGE_SIZE, normalizeAdminTablePageSize } from "@/lib/admin-pagination";
import { parseGradeReportText } from "@/lib/grade-report-parser";
import type { GradeReportDiagnostics } from "@/lib/grade-report-parser";

const STATUS_FILTERS = ["pending", "returned", "resubmitted", "physical", "cleared"] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

function getStatusWhere(status: StatusFilter): Prisma.SubmissionWhereInput {
  const hasBothDocuments = {
    coeFileUrl: { not: "" },
    gradeFileUrl: { not: "" },
  };
  const activeGrantee = {
    grantee: {
      is: {
        status: { notIn: ["REMOVED", "REVOKED"] },
        user: { is: { isActive: true } },
      },
    },
  } satisfies Prisma.SubmissionWhereInput;

  switch (status) {
    case "pending":
      return {
        ...hasBothDocuments,
        ...activeGrantee,
        status: "PENDING",
        resubmittedFields: { isEmpty: true },
      };
    case "returned":
      return {
        ...hasBothDocuments,
        ...activeGrantee,
        status: { in: ["RETURNED_FOR_EDIT", "REJECTED"] },
      };
    case "resubmitted":
      return {
        ...hasBothDocuments,
        ...activeGrantee,
        status: "PENDING",
        resubmittedFields: { isEmpty: false },
      };
    case "physical":
      return {
        ...hasBothDocuments,
        ...activeGrantee,
        status: "AWAITING_PHYSICAL_CTC",
      };
    case "cleared":
      return { ...hasBothDocuments, status: "APPROVED" };
  }
}

function buildSearchWhere(search: string): Prisma.SubmissionWhereInput | null {
  if (!search) return null;

  const contains = { contains: search, mode: Prisma.QueryMode.insensitive };
  return {
    OR: [
      { semester: contains },
      { grantee: { is: { school: contains } } },
      { grantee: { is: { yearLevel: contains } } },
      { grantee: { is: { user: { is: { fullName: contains } } } } },
      { grantee: { is: { user: { is: { email: contains } } } } },
    ],
  };
}

function getGradeDiagnostics(
  value: Prisma.JsonValue | null,
  ocrGwa: number | null,
  ocrRawText: string | null,
): GradeReportDiagnostics | null {
  if (ocrRawText?.trim()) {
    const parsed = parseGradeReportText(ocrRawText);
    return {
      detectedScale: parsed.detectedScale,
      estimatedGwa: parsed.estimatedGwa,
      gwaCheckStatus: parsed.gwaCheckStatus,
      meetsGwaRequirement: parsed.meetsGwaRequirement,
      gwaMessage: parsed.gwaMessage,
      hasPossibleFailingGrade: parsed.hasPossibleFailingGrade,
      flaggedSubjects: parsed.flaggedSubjects,
      flaggedGrades: parsed.flaggedGrades,
      possibleFailingGradeMessage: parsed.possibleFailingGradeMessage,
    };
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const parsedRows = value as Prisma.JsonObject;
  const diagnosticsValue = parsedRows.gradeDiagnostics ?? parsedRows.clientGradeDiagnostics;
  if (!diagnosticsValue || typeof diagnosticsValue !== "object" || Array.isArray(diagnosticsValue)) {
    return null;
  }

  const diagnostics = diagnosticsValue as Prisma.JsonObject;
  const detectedScale =
    diagnostics.detectedScale === "PERCENTAGE_100" ||
    diagnostics.detectedScale === "SCALE_1_TO_5"
      ? diagnostics.detectedScale
      : null;
  const estimatedGwa =
    typeof diagnostics.estimatedGwa === "number" && Number.isFinite(diagnostics.estimatedGwa)
      ? diagnostics.estimatedGwa
      : ocrGwa;
  const flaggedSubjects = Array.isArray(diagnostics.flaggedSubjects)
    ? diagnostics.flaggedSubjects
        .filter((subject): subject is string => typeof subject === "string")
    : [];
  const flaggedGrades = Array.isArray(diagnostics.flaggedGrades)
    ? diagnostics.flaggedGrades.filter((grade): grade is string => typeof grade === "string")
    : flaggedSubjects;
  const hasPossibleFailingGrade =
    diagnostics.hasPossibleFailingGrade === true ||
    flaggedSubjects.length > 0 ||
    flaggedGrades.length > 0;
  const meetsGwaRequirement =
    typeof diagnostics.meetsGwaRequirement === "boolean"
      ? diagnostics.meetsGwaRequirement
      : estimatedGwa === null || detectedScale === null
        ? null
        : detectedScale === "PERCENTAGE_100"
          ? estimatedGwa >= 80
          : estimatedGwa <= 2.5;
  const gwaCheckStatus =
    diagnostics.gwaCheckStatus === "MEETS_REQUIREMENT" ||
    diagnostics.gwaCheckStatus === "BELOW_REQUIREMENT" ||
    diagnostics.gwaCheckStatus === "UNAVAILABLE"
      ? diagnostics.gwaCheckStatus
      : meetsGwaRequirement === null
        ? "UNAVAILABLE"
        : meetsGwaRequirement
          ? "MEETS_REQUIREMENT"
          : "BELOW_REQUIREMENT";
  return {
    detectedScale,
    estimatedGwa,
    gwaCheckStatus,
    meetsGwaRequirement,
    gwaMessage:
      typeof diagnostics.gwaMessage === "string"
        ? diagnostics.gwaMessage
        : "GWA could not be auto-calculated — SK Admin will verify.",
    hasPossibleFailingGrade,
    flaggedSubjects,
    flaggedGrades,
    possibleFailingGradeMessage:
      typeof diagnostics.possibleFailingGradeMessage === "string"
        ? diagnostics.possibleFailingGradeMessage
        : hasPossibleFailingGrade
          ? "Possible failing grade detected. An SK Admin will verify your official grade report."
          : null,
  };
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = await ensureProfile(user);
  if (!admin || (admin.role !== Role.SK_OFFICIAL && admin.role !== Role.SUPER_ADMIN)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const params = request.nextUrl.searchParams;
  const statusValue = params.get("status") ?? "pending";
  if (!STATUS_FILTERS.includes(statusValue as StatusFilter)) {
    return NextResponse.json({ error: "Invalid submissions status filter." }, { status: 400 });
  }

  const statusFilter = statusValue as StatusFilter;
  const requestedPage = Number.parseInt(params.get("page") ?? "1", 10);
  const requestedLimit = Number.parseInt(params.get("limit") ?? String(DEFAULT_ADMIN_TABLE_PAGE_SIZE), 10);
  const pageSize = normalizeAdminTablePageSize(requestedLimit);
  const pageNumber = Number.isFinite(requestedPage) ? Math.max(1, requestedPage) : 1;
  const semester = params.get("semester")?.trim() ?? "";
  const search = params.get("search")?.trim() ?? "";
  const searchWhere = buildSearchWhere(search);
  const currentWhere: Prisma.SubmissionWhereInput = {
    AND: [
      getStatusWhere(statusFilter),
      ...(statusFilter === "cleared" && semester && semester !== "all" ? [{ semester }] : []),
      ...(searchWhere ? [searchWhere] : []),
    ],
  };

  const countWhere = (statusToCount: StatusFilter): Prisma.SubmissionWhereInput => getStatusWhere(statusToCount);

  try {
    const [
      totalCount,
      pendingReviewCount,
      returnedForEditsCount,
      resubmittedReviewCount,
      physicalCtcCount,
      fullyClearedCount,
      semesterRows,
      academicTermState,
    ] = await Promise.all([
      prisma.submission.count({ where: currentWhere }),
      prisma.submission.count({ where: countWhere("pending") }),
      prisma.submission.count({ where: countWhere("returned") }),
      prisma.submission.count({ where: countWhere("resubmitted") }),
      prisma.submission.count({ where: countWhere("physical") }),
      prisma.submission.count({ where: countWhere("cleared") }),
      statusFilter === "cleared"
        ? prisma.submission.findMany({
            where: getStatusWhere("cleared"),
            distinct: ["semester"],
            orderBy: { semester: "asc" },
            select: { semester: true },
          })
        : Promise.resolve([]),
      getAcademicTermScheduleState(),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const page = Math.min(pageNumber, totalPages);
    const selectSubmission = (
      includeFlaggedFields: boolean,
      includeStrictManualReview: boolean,
      includeResubmittedFields: boolean,
    ) => ({
      id: true,
      semester: true,
      gradeFileUrl: true,
      coeFileUrl: true,
      ...(includeStrictManualReview ? { requiresStrictManualReview: true } : {}),
      ocrStatus: true,
      ocrGwa: true,
      ocrParsedRows: true,
      ocrRawText: true,
      status: true,
      coeStatus: true,
      gradesStatus: true,
      reviewNotes: true,
      coeReviewNotes: true,
      gradesReviewNotes: true,
      ...(includeResubmittedFields ? { resubmittedFields: true } : {}),
      ...(includeFlaggedFields ? { flaggedFields: true } : {}),
      submittedAt: true,
      grantee: {
        select: {
          id: true,
          school: true,
          yearLevel: true,
          user: { select: { fullName: true, email: true } },
        },
      },
    });

    let submissions;
    try {
      submissions = await prisma.submission.findMany({
        where: currentWhere,
        orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: selectSubmission(true, true, true),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const missingFlaggedFields = /flaggedFields/i.test(message);
      const missingStrictManualReview = /requiresStrictManualReview/i.test(message);
      const missingResubmittedFields = /resubmittedFields/i.test(message);
      if (!missingFlaggedFields && !missingStrictManualReview && !missingResubmittedFields) {
        throw error;
      }

      console.warn("Admin submissions query is using a legacy Prisma field selection.", {
        missingFlaggedFields,
        missingStrictManualReview,
        missingResubmittedFields,
      });
      submissions = await prisma.submission.findMany({
        where: currentWhere,
        orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: selectSubmission(
          !missingFlaggedFields,
          !missingStrictManualReview,
          !missingResubmittedFields,
        ),
      });
    }

    const rows = submissions.map(({ ocrParsedRows, ocrGwa, ocrRawText, ...submission }) => ({
      ...submission,
      flaggedFields: "flaggedFields" in submission ? submission.flaggedFields ?? [] : [],
      resubmittedFields:
        "resubmittedFields" in submission ? submission.resubmittedFields ?? [] : [],
      requiresStrictManualReview:
        "requiresStrictManualReview" in submission
          ? submission.requiresStrictManualReview
          : false,
      gradeDiagnostics: getGradeDiagnostics(ocrParsedRows, ocrGwa, ocrRawText),
      submittedAt: submission.submittedAt.toISOString(),
    }));

    return NextResponse.json({
      rows,
      counts: {
        pending: pendingReviewCount,
        returned: returnedForEditsCount,
        resubmitted: resubmittedReviewCount,
        physical: physicalCtcCount,
        cleared: fullyClearedCount,
      },
      totalCount,
      page,
      pageSize,
      totalPages,
      semesters: semesterRows.map((row) => row.semester),
      academicTermWindow: academicTermState.window,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load submissions.";
    console.error("Failed to load paginated submissions:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}