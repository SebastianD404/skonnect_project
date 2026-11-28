import { GranteeStatus, Role, SubmissionStatus } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { ensureProfile } from "@/lib/auth";
import { getProfilingRegistrationCountByStatusSince, prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import {
  skeapApplicationInquiryWhere,
  supportInboxInquiryWhere,
} from "@/lib/inquiries/filters";
import { getAcademicYearDateRange } from "@/lib/semester";
import { getSkeapWaitlistCycle } from "@/lib/skeap-waitlist-cycle";

function getViewedAt(request: NextRequest, cookieName: string) {
  const value = request.cookies.get(cookieName)?.value;
  if (!value) return null;

  const viewedAt = new Date(value);
  if (Number.isNaN(viewedAt.getTime())) {
    throw new Error(`Invalid viewed timestamp in ${cookieName}.`);
  }
  return viewedAt;
}

function isTransientConnectionError(error: unknown) {
  return error instanceof Error &&
    /server has closed the connection|connection terminated unexpectedly|connection reset by peer|socket hang up/i
      .test(error.message);
}

async function getWaitlistCountSince(since: Date, rangeStart: Date, rangeEnd: Date) {
  const activeEntries = await prisma.skeapApplication.findMany({
    where: {
      status: SubmissionStatus.WAITLISTED,
      submittedAt: { gte: rangeStart, lt: rangeEnd },
    },
    select: {
      id: true,
      submittedAt: true,
      inquiry: { select: { id: true } },
    },
  });
  if (activeEntries.length === 0) return 0;

  const applicationIds = activeEntries.map((entry) => entry.id);
  const inquiryIds = activeEntries.flatMap((entry) => entry.inquiry ? [entry.inquiry.id] : []);
  const [waitlistAdditionLogs, approvalLogs] = await Promise.all([
    prisma.auditLog.findMany({
      where: {
        action: "APPLICATION_ADDED_TO_WAITLIST",
        targetTable: "skeap_applications",
        targetId: { in: applicationIds },
        createdAt: { gt: since },
      },
      select: { targetId: true },
    }),
    inquiryIds.length > 0
      ? prisma.auditLog.findMany({
          where: {
            action: "APPLICATION_APPROVED",
            targetTable: "inquiries",
            targetId: { in: inquiryIds },
            createdAt: { gt: since },
          },
          select: { targetId: true },
        })
      : Promise.resolve([]),
  ]);

  const unreadApplicationIds = new Set(
    activeEntries
      .filter((entry) => entry.submittedAt > since)
      .map((entry) => entry.id),
  );
  for (const log of waitlistAdditionLogs) {
    unreadApplicationIds.add(log.targetId);
  }

  const applicationIdByInquiryId = new Map(
    activeEntries.flatMap((entry) => entry.inquiry ? [[entry.inquiry.id, entry.id] as const] : []),
  );
  for (const log of approvalLogs) {
    const applicationId = applicationIdByInquiryId.get(log.targetId);
    if (applicationId) unreadApplicationIds.add(applicationId);
  }

  return unreadApplicationIds.size;
}

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const admin = await ensureProfile(user);
    if (!admin || (admin.role !== Role.SK_OFFICIAL && admin.role !== Role.SUPER_ADMIN)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  } catch (error) {
    console.error("Failed to authenticate admin sidebar counts request:", error);
    return NextResponse.json({ error: "Failed to load sidebar counts." }, { status: 500 });
  }

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const queryGranteesLastViewed = new URL(request.url).searchParams.get("granteesLastViewed");
  const granteesLastViewedFromQuery = queryGranteesLastViewed
    ? new Date(queryGranteesLastViewed)
    : null;
  if (queryGranteesLastViewed && (!granteesLastViewedFromQuery || Number.isNaN(granteesLastViewedFromQuery.getTime()))) {
    return NextResponse.json({ error: "Invalid Grantees viewed timestamp." }, { status: 400 });
  }
  const queryGraduatedGranteesLastViewed = new URL(request.url).searchParams.get("graduatedGranteesLastViewed");
  const graduatedGranteesLastViewedFromQuery = queryGraduatedGranteesLastViewed
    ? new Date(queryGraduatedGranteesLastViewed)
    : null;
  if (
    queryGraduatedGranteesLastViewed &&
    (!graduatedGranteesLastViewedFromQuery ||
      Number.isNaN(graduatedGranteesLastViewedFromQuery.getTime()))
  ) {
    return NextResponse.json({ error: "Invalid Graduated Scholars viewed timestamp." }, { status: 400 });
  }
  const queryWaitlistSince = new URL(request.url).searchParams.get("waitlistSince");
  const waitlistSince = queryWaitlistSince ? new Date(queryWaitlistSince) : new Date(0);
  if (queryWaitlistSince && Number.isNaN(waitlistSince.getTime())) {
    return NextResponse.json({ error: "Invalid Waitlist viewed timestamp." }, { status: 400 });
  }
  let inquiryLastViewed: Date | null;
  let skeapLastViewed: Date | null;
  let submissionsLastViewed: Date | null;
  let kkProfilingLastViewed: Date | null;
  let granteesLastViewed: Date | null;
  let graduatedGranteesLastViewed: Date | null;
  let membersLastViewed: Date | null;
  try {
    inquiryLastViewed = getViewedAt(request, "admin-inquiries-last-viewed");
    skeapLastViewed = getViewedAt(request, "admin-skeap-applications-last-viewed");
    submissionsLastViewed = getViewedAt(request, "admin-submissions-last-viewed");
    kkProfilingLastViewed = getViewedAt(request, "admin-kk-profiling-last-viewed");
    granteesLastViewed =
      getViewedAt(request, "admin-grantees-last-viewed") ??
      granteesLastViewedFromQuery;
    graduatedGranteesLastViewed =
      getViewedAt(request, "admin-graduated-grantees-last-viewed") ??
      graduatedGranteesLastViewedFromQuery;
    membersLastViewed = getViewedAt(request, "admin-members-last-viewed");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid viewed timestamp.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const applicationStatusFilter = {
    OR: ["pending", "pre_qualified", "return", "resubm", "respond"].flatMap((pattern) => [
      { reviewStatus: { contains: pattern, mode: "insensitive" as const } },
      { response: { contains: pattern, mode: "insensitive" as const } },
    ]),
  };

  try {
    const activeWaitlistRange = getAcademicYearDateRange(getSkeapWaitlistCycle());
    if (!activeWaitlistRange) {
      throw new Error("Unable to determine the active SKEAP waitlist cycle.");
    }

    const loadCounts = () => Promise.all([
      prisma.inquiry.count({
        where: {
          ...supportInboxInquiryWhere,
          isResolved: false,
          createdAt: { gte: inquiryLastViewed ?? startOfToday },
        },
      }),
      prisma.inquiry.count({
        where: {
          ...skeapApplicationInquiryWhere,
          NOT: [
            { reviewStatus: { contains: "cancel", mode: "insensitive" } },
            { reviewStatus: { contains: "approve", mode: "insensitive" } },
          ],
          AND: [applicationStatusFilter],
          createdAt: { gte: skeapLastViewed ?? startOfToday },
        },
      }),
      getWaitlistCountSince(waitlistSince, activeWaitlistRange.start, activeWaitlistRange.end),
      prisma.submission.count({ where: { status: "PENDING", submittedAt: { gte: submissionsLastViewed ?? startOfToday } } }),
      getProfilingRegistrationCountByStatusSince(
        "Pending",
        kkProfilingLastViewed ?? startOfToday,
      ),
      getProfilingRegistrationCountByStatusSince(
        "Resubmitted",
        kkProfilingLastViewed ?? startOfToday,
      ),
      prisma.grantee.count({
        where: {
          createdAt: granteesLastViewed
            ? { gt: granteesLastViewed }
            : { gte: startOfToday },
        },
      }),
      prisma.grantee.count({
        where: {
          status: GranteeStatus.GRADUATED,
          graduatedAt: graduatedGranteesLastViewed
            ? { gt: graduatedGranteesLastViewed }
            : { gte: startOfToday },
        },
      }),
      getProfilingRegistrationCountByStatusSince("Approved", membersLastViewed ?? startOfToday),
      prisma.grantee.count({
        where: {
          status: { in: [GranteeStatus.ACTIVE, GranteeStatus.PROBATIONARY] },
          exitClearanceStatus: "SUBMITTED",
        },
      }),
    ]);

    let countResults: Awaited<ReturnType<typeof loadCounts>>;
    try {
      countResults = await loadCounts();
    } catch (error) {
      if (!isTransientConnectionError(error)) throw error;
      countResults = await loadCounts();
    }

    const [
      openInquiryCount,
      skeapApplicationCount,
      waitlistCount,
      pendingDocumentCount,
      pendingProfilingRegistrationCount,
      resubmittedProfilingRegistrationCount,
      newGranteeCount,
      graduatedGranteeCount,
      approvedMemberCount,
      exitClearanceCount,
    ] = countResults;

    return NextResponse.json(
      {
        counts: {
          openInquiryCount,
          skeapApplicationCount,
          waitlistCount,
          pendingDocumentCount,
          profilingRegistrationCount:
            pendingProfilingRegistrationCount + resubmittedProfilingRegistrationCount,
          pendingProfilingRegistrationCount,
          resubmittedProfilingRegistrationCount,
          newGranteeCount,
          graduatedGranteeCount,
          approvedMemberCount,
          exitClearanceCount,
        },
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("Failed to load admin sidebar counts:", error);
    return NextResponse.json({ error: "Failed to load sidebar counts." }, { status: 500 });
  }
}
