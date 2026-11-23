import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ensureProfile } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatTitleCaseName } from "@/lib/display-name";
import { exportToExcel } from "@/lib/utils/export";
import { normalizeSkeapSchoolName } from "@/lib/skeap-school";
import { logAuditEvent } from "@/lib/audit/logger";
import { createCsvResponse, parseReportDateRange, parseReportFormat } from "@/lib/report-export";

const CSV_COLUMNS = [
  { header: "Name", key: "fullName" },
  { header: "Email", key: "email" },
  { header: "Contact No", key: "contactNumber" },
  { header: "School", key: "school" },
  { header: "Course", key: "course" },
  { header: "Year Level", key: "yearLevel" },
  { header: "Status", key: "status" },
  { header: "Enrolled At", key: "dateEnrolled" },
] as const;

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const appUser = await ensureProfile(user);
  if (!appUser || (appUser.role !== "SK_OFFICIAL" && appUser.role !== "SUPER_ADMIN")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  const format = parseReportFormat(request.nextUrl.searchParams.get("format"));
  const dateRange = parseReportDateRange(request.nextUrl.searchParams);
  if (!format) return NextResponse.json({ error: "Format must be xlsx or csv." }, { status: 400 });
  if (dateRange.error) return NextResponse.json({ error: dateRange.error }, { status: 400 });

  const restoredAfterRemovalSql = `EXISTS (
    SELECT 1
    FROM "audit_logs" role_change
    WHERE role_change."targetTable" = 'users'
      AND role_change."targetId" = profile_user."id"
      AND role_change."action" = 'UPDATE_USER_ROLE'
      AND role_change."afterData"->>'role' = 'GRANTEE'
      AND role_change."createdAt" >= g."updatedAt"
      AND NOT EXISTS (
        SELECT 1
        FROM "audit_logs" newer_role_change
        WHERE newer_role_change."targetTable" = 'users'
          AND newer_role_change."targetId" = profile_user."id"
          AND newer_role_change."action" = 'UPDATE_USER_ROLE'
          AND newer_role_change."createdAt" > role_change."createdAt"
      )
  )`;
  const profileStatusSql = `AND profile_user."role"::text = 'GRANTEE' AND (
       g."status"::text IN ('ACTIVE', 'PROBATIONARY')
       OR (g."status"::text = 'REMOVED' AND ${restoredAfterRemovalSql})
     )`;
  const pageKeys = await prisma.$queryRawUnsafe<Array<{
    source: "profile" | "fallback";
    recordId: string;
    userId: string;
  }>>(
    `SELECT 'profile'::text AS "source", g."id"::text AS "recordId", g."userId"::text AS "userId", g."updatedAt" AS "updatedAt"
     FROM "grantees" g
     JOIN "users" profile_user ON profile_user."id" = g."userId"
     LEFT JOIN "kk_profiles" kk_profile ON kk_profile."id" = profile_user."kkProfileId"
     WHERE TRUE ${profileStatusSql}
       AND ($2::timestamp IS NULL OR g."dateEnrolled" >= $2::timestamp)
       AND ($3::timestamp IS NULL OR g."dateEnrolled" < $3::timestamp)
       AND (
         $1 = ''
         OR concat_ws(
           ' ',
           profile_user."fullName",
           profile_user."email",
           profile_user."phoneNumber",
           kk_profile."fullName",
           kk_profile."firstName",
           kk_profile."middleName",
           kk_profile."lastName",
           kk_profile."contactNumber",
           g."school",
           g."yearLevel"
         ) ILIKE '%' || $1 || '%'
         OR EXISTS (
           SELECT 1
           FROM "skeap_applications" search_application
           WHERE search_application."userId" = profile_user."id"
             AND search_application."contactNumber" ILIKE '%' || $1 || '%'
         )
       )
     UNION ALL
     SELECT 'fallback'::text AS "source", ('user-' || u."id")::text AS "recordId", u."id"::text AS "userId", u."updatedAt" AS "updatedAt"
     FROM "users" u
     LEFT JOIN "kk_profiles" kk_profile ON kk_profile."id" = u."kkProfileId"
     WHERE u."role"::text = 'GRANTEE'
       AND NOT EXISTS (SELECT 1 FROM "grantees" g WHERE g."userId" = u."id")
       AND ($2::timestamp IS NULL OR u."createdAt" >= $2::timestamp)
       AND ($3::timestamp IS NULL OR u."createdAt" < $3::timestamp)
       AND (
         $1 = ''
         OR concat_ws(
           ' ',
           u."fullName",
           u."email",
           u."phoneNumber",
           kk_profile."fullName",
           kk_profile."firstName",
           kk_profile."middleName",
           kk_profile."lastName",
           kk_profile."contactNumber"
         ) ILIKE '%' || $1 || '%'
         OR EXISTS (
           SELECT 1
           FROM "skeap_applications" search_application
           WHERE search_application."userId" = u."id"
             AND search_application."contactNumber" ILIKE '%' || $1 || '%'
         )
       )
     ORDER BY "updatedAt" DESC, "recordId" ASC`,
    query,
    dateRange.startDate,
    dateRange.endDateExclusive
  );
  const [grantees, fallbackUsers] = await Promise.all([
    prisma.grantee.findMany({
      where: { id: { in: pageKeys.filter((item) => item.source === "profile").map((item) => item.recordId) } },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        status: true,
        school: true,
        yearLevel: true,
        dateEnrolled: true,
        user: {
          select: {
            fullName: true,
            email: true,
            phoneNumber: true,
            role: true,
            skeapApplications: {
              where: { status: "APPROVED" },
              orderBy: { submittedAt: "desc" },
              take: 1,
              select: { currentCourse: true, contactNumber: true },
            },
          },
        },
      },
    }),
    prisma.user.findMany({
      where: { id: { in: pageKeys.filter((item) => item.source === "fallback").map((item) => item.userId) } },
      select: {
        id: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        createdAt: true,
        skeapApplications: {
          where: { status: "APPROVED" },
          orderBy: { submittedAt: "desc" },
          take: 1,
          select: {
            currentCourse: true,
            contactNumber: true,
            school: true,
            yearLevel: true,
          },
        },
      },
    }),
  ]);
  const profileRows = grantees.map((grantee) => ({
    fullName: formatTitleCaseName(grantee.user.fullName),
    email: grantee.user.email,
    contactNumber: grantee.user.skeapApplications[0]?.contactNumber || grantee.user.phoneNumber,
    school: normalizeSkeapSchoolName(grantee.school),
    course: grantee.user.skeapApplications[0]?.currentCourse || "—",
    yearLevel: grantee.yearLevel,
    status:
      grantee.status === "ACTIVE" ||
      grantee.status === "PROBATIONARY" ||
      (grantee.status === "REMOVED" && grantee.user.role === "GRANTEE")
        ? "Active"
        : grantee.status,
    dateEnrolled: grantee.dateEnrolled,
  }));
  const fallbackRows = fallbackUsers.map((user) => ({
    fullName: formatTitleCaseName(user.fullName),
    email: user.email,
    contactNumber: user.skeapApplications[0]?.contactNumber || user.phoneNumber,
    school: normalizeSkeapSchoolName(user.skeapApplications[0]?.school || "") || "No school provided",
    course: user.skeapApplications[0]?.currentCourse || "—",
    yearLevel: user.skeapApplications[0]?.yearLevel || "No year level provided",
    status: "Active",
    dateEnrolled: user.createdAt,
  }));
  const profilesById = new Map(grantees.map((grantee, index) => [grantee.id, profileRows[index]]));
  const fallbacksById = new Map(fallbackUsers.map((user, index) => [`user-${user.id}`, fallbackRows[index]]));
  const exportRows = pageKeys.flatMap((item) => {
    const row = item.source === "profile" ? profilesById.get(item.recordId) : fallbacksById.get(item.recordId);
    return row ? [row] : [];
  });
  logAuditEvent({
    actorId: appUser.id,
    actorEmail: appUser.email,
    action: "RECORDS_EXPORTED",
    resource: "grantees",
    metadata: {
      recordCount: exportRows.length,
      filters: {
        status: "ACTIVE",
        query: query || null,
        startDate: dateRange.startDate?.toISOString() ?? null,
        endDate: dateRange.endDateExclusive?.toISOString() ?? null,
      },
    },
  });

  if (format === "csv") return createCsvResponse(exportRows, CSV_COLUMNS, "SKEAP-Active-Scholars.xlsx");

  const file = await exportToExcel(exportRows, "grantee-records", "grantees");
  return new NextResponse(file.body, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${file.filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
