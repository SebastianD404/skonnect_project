import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import AdminGranteesPageClient from "../AdminGranteesPageClient";
import type { GranteeTableRow } from "../grantees/GranteeStatusTable";
import { ensureProfile } from "@/lib/auth";
import { normalizeSkeapSchoolName } from "@/lib/skeap-school";
import { normalizeAdminTablePageSize } from "@/lib/admin-pagination";
import { getGranteeGraduationProgress } from "@/lib/grantee-graduation-readiness";
import { syncComplianceDeadlines } from "@/lib/compliance-deadlines";

export const dynamic = "force-dynamic";

type ActiveGranteesCountRow = {
  all_count: number;
  due_count: number;
  submitted_count: number;
  selected_count: number;
};

type ActiveGranteeMVRow = {
  grantee_id: string;
  full_name: string;
  email: string;
  school: string;
  year_level: string;
  status: GranteeTableRow["status"];
  contact_number: string | null;
  enrolled_at: Date;
  graduated_at: Date | null;
  graduation_ready_at: Date | null;
  exit_clearance_status: GranteeTableRow["exitClearanceStatus"];
  exit_clearance_url: string | null;
  exit_clearance_file_name: string | null;
  exit_clearance_submitted_at: Date | null;
  graduation_remarks: string | null;
  retention_expires_at: Date | null;
  updated_at: Date;
  current_journey_semester_index: number;
  validated_journey_semester_indexes: number[];
  journey_nodes: GranteeTableRow["journeyNodes"];
  journey_submissions: {
    semester: string;
    status: string;
    submittedAt: Date | string;
    reviewedAt: Date | string | null;
  }[];
  journey_configured: boolean;
  is_ready_for_graduation: boolean;
  is_due_for_graduation: boolean;
  journey_start: string | null;
  journey_end: string | null;
  journey_start_academic_year: string | null;
  journey_start_semester: number | null;
  journey_end_semester: number | null;
  entry_academic_year: string | null;
  entry_semester: string | null;
};

function normalizeTokens(value: string) {
  return value
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function buildSearchFilter(tokens: string[]) {
  if (!tokens.length) return Prisma.empty;

  const tokenFilters = tokens.map((token) => Prisma.sql`(
    POSITION(${token} IN LOWER(COALESCE(full_name, ''))) > 0
    OR POSITION(${token} IN LOWER(COALESCE(user_full_name, ''))) > 0
    OR POSITION(${token} IN LOWER(COALESCE(email, ''))) > 0
    OR POSITION(${token} IN LOWER(COALESCE(phone_number, ''))) > 0
    OR POSITION(${token} IN LOWER(COALESCE(profile_full_name, ''))) > 0
    OR POSITION(${token} IN LOWER(COALESCE(profile_first_name, ''))) > 0
    OR POSITION(${token} IN LOWER(COALESCE(profile_middle_name, ''))) > 0
    OR POSITION(${token} IN LOWER(COALESCE(profile_last_name, ''))) > 0
    OR POSITION(${token} IN LOWER(COALESCE(school, ''))) > 0
    OR POSITION(${token} IN LOWER(COALESCE(year_level, ''))) > 0
    OR EXISTS (
      SELECT 1
      FROM UNNEST(application_contact_numbers) AS app_contact(value)
      WHERE POSITION(${token} IN LOWER(app_contact.value)) > 0
    )
  )`);

  return Prisma.sql`AND ${Prisma.join(tokenFilters, " AND ")}`;
}

export default async function AdminGranteesPage({ searchParams }: {
  searchParams: Promise<{
    page?: string | string[];
    pageSize?: string | string[];
    q?: string | string[];
    search?: string | string[];
    filter?: string | string[];
  }>;
}) {
  const resolvedSearchParams = await searchParams;
  const rawPage = Array.isArray(resolvedSearchParams.page) ? resolvedSearchParams.page[0] : resolvedSearchParams.page;
  const rawPageSize = Array.isArray(resolvedSearchParams.pageSize) ? resolvedSearchParams.pageSize[0] : resolvedSearchParams.pageSize;
  const rawQ = Array.isArray(resolvedSearchParams.q) ? resolvedSearchParams.q[0] : resolvedSearchParams.q;
  const rawSearch = Array.isArray(resolvedSearchParams.search)
    ? resolvedSearchParams.search[0]
    : resolvedSearchParams.search;
  const rawFilter = Array.isArray(resolvedSearchParams.filter)
    ? resolvedSearchParams.filter[0]
    : resolvedSearchParams.filter;
  const query = String(rawQ ?? rawSearch ?? "").trim();
  const dueFilter = rawFilter === "due";
  const submittedFilter = rawFilter === "submitted";
  const requestedPage = Number(rawPage || 1);
  const page = Number.isFinite(requestedPage) ? Math.max(1, Math.floor(requestedPage)) : 1;
  const pageSize = normalizeAdminTablePageSize(Number(rawPageSize));
  const skip = (page - 1) * pageSize;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const appUser = await ensureProfile(user);
  if (!appUser) redirect("/login");
  if (appUser.role === "SK_OFFICIAL" || appUser.role === "SUPER_ADMIN") {
    try {
      await syncComplianceDeadlines();
    } catch (error) {
      console.error("Could not sync SKEAP requirement deadlines for the admin grantees page:", error);
    }
  }

  const searchFilter = buildSearchFilter(normalizeTokens(query));
  const selectedFilter = dueFilter
    ? Prisma.sql`is_due_for_graduation`
    : submittedFilter
      ? Prisma.sql`has_clearance_submitted`
      : Prisma.sql`TRUE`;

  const [countRows, grantees] = await Promise.all([
    prisma.$queryRaw<ActiveGranteesCountRow[]>(Prisma.sql`
      SELECT
        COUNT(*)::integer AS all_count,
        COUNT(*) FILTER (WHERE is_due_for_graduation)::integer AS due_count,
        COUNT(*) FILTER (WHERE has_clearance_submitted)::integer AS submitted_count,
        COUNT(*) FILTER (WHERE ${selectedFilter})::integer AS selected_count
      FROM active_grantees_mv
      WHERE TRUE ${searchFilter}
    `),
    prisma.$queryRaw<ActiveGranteeMVRow[]>(Prisma.sql`
      SELECT
        grantee_id,
        full_name,
        email,
        school,
        year_level,
        status,
        contact_number,
        enrolled_at,
        graduated_at,
        graduation_ready_at,
        exit_clearance_status,
        exit_clearance_url,
        exit_clearance_file_name,
        exit_clearance_submitted_at,
        graduation_remarks,
        retention_expires_at,
        updated_at,
        current_journey_semester_index,
        validated_journey_semester_indexes,
        journey_nodes,
        journey_submissions,
        journey_configured,
        is_ready_for_graduation,
        is_due_for_graduation,
        journey_start,
        journey_end,
        journey_start_academic_year,
        journey_start_semester,
        journey_end_semester,
        entry_academic_year,
        entry_semester
      FROM active_grantees_mv
      WHERE TRUE
        ${searchFilter}
        ${dueFilter ? Prisma.sql`AND is_due_for_graduation` : Prisma.empty}
        ${submittedFilter ? Prisma.sql`AND has_clearance_submitted` : Prisma.empty}
      ORDER BY updated_at DESC, grantee_id ASC
      LIMIT ${pageSize}
      OFFSET ${skip}
    `),
  ]);
  const counts = countRows[0];
  if (!counts) throw new Error("The active grantee view did not return filter counts.");

  const granteeRows: GranteeTableRow[] = grantees.map((grantee) => {
    const fallbackProgress = grantee.journey_nodes.length === 0
      ? getGranteeGraduationProgress({
          submissions: grantee.journey_submissions,
          dateEnrolled: grantee.enrolled_at,
          yearLevel: grantee.year_level,
          journeyStart: grantee.journey_start,
          journeyEnd: grantee.journey_end,
          startAcademicYear: grantee.journey_start_academic_year,
          startSemester:
            grantee.journey_start_semester === 1 || grantee.journey_start_semester === 2
              ? grantee.journey_start_semester
              : null,
          endSemester:
            grantee.journey_end_semester === 1 || grantee.journey_end_semester === 2
              ? grantee.journey_end_semester
              : null,
          entryTerm:
            grantee.entry_academic_year && grantee.entry_semester
              ? `${grantee.entry_academic_year} ${grantee.entry_semester}`
              : undefined,
        })
      : null;
    const journeyNodes = fallbackProgress
      ? fallbackProgress.nodes.map((node) => ({
          index: node.index,
          semester: node.semester,
          yearNumber: node.yearNumber,
          semesterNumber: node.semesterNumber,
          academicTermCaption: node.academicTermCaption,
          status: node.status,
        }))
      : grantee.journey_nodes;
    const validatedJourneySemesterIndexes =
      fallbackProgress?.validatedSemesterIndexes ??
      grantee.validated_journey_semester_indexes;
    const graduationReadyAt = grantee.graduation_ready_at?.toISOString() ?? null;

    return {
      id: grantee.grantee_id,
      fullName: grantee.full_name,
      email: grantee.email,
      school: normalizeSkeapSchoolName(grantee.school),
      yearLevel: grantee.year_level,
      currentJourneySemesterIndex:
        fallbackProgress?.currentSemesterIndex ??
        grantee.current_journey_semester_index,
      validatedJourneySemesterIndexes,
      journeyNodes,
      journeyConfigured: grantee.journey_configured,
      isDueForGraduation: grantee.is_due_for_graduation,
      status: grantee.status,
      graduationReadyAt,
      isReadyForGraduation:
        Boolean(graduationReadyAt) ||
        (fallbackProgress
          ? fallbackProgress.nodes.length > 0 &&
            fallbackProgress.validatedSemesterIndexes.length >= fallbackProgress.nodes.length
          : grantee.is_ready_for_graduation),
      exitClearanceStatus: grantee.exit_clearance_status,
      exitClearanceUrl: grantee.exit_clearance_url,
      exitClearanceFileName: grantee.exit_clearance_file_name,
      exitClearanceSubmittedAt: grantee.exit_clearance_submitted_at?.toISOString() ?? null,
      graduationRemarks: grantee.graduation_remarks,
      contactNumber: grantee.contact_number?.trim() || null,
      dateEnrolled: grantee.enrolled_at.toISOString(),
      graduatedAt: grantee.graduated_at?.toISOString() ?? null,
      retentionExpiresAt: grantee.retention_expires_at?.toISOString() ?? null,
      updatedAt: grantee.updated_at.toISOString(),
      detailsHref: `/admin/grantees/${grantee.grantee_id}`,
    };
  });

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 sm:gap-8">
      <AdminGranteesPageClient
        grantees={granteeRows}
        page={page}
        pageSize={pageSize}
        totalCount={counts.selected_count}
        allCount={counts.all_count}
        query={query}
        dueCount={counts.due_count}
        submittedCount={counts.submitted_count}
      />
    </div>
  );
}
