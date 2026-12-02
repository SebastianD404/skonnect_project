import { SubmissionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSkeapComplianceSemester } from "@/lib/skeap-compliance-probation";

const MANILA_TIME_ZONE = "Asia/Manila";
const DAY_MS = 24 * 60 * 60 * 1000;
const WARNING_TITLE = "Action Required: CTC & Requirement Submission Deadline";
const EXPIRED_TITLE = "Final Notice: SKEAP Requirement Deadline Passed";

type ManilaDateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function getManilaParts(value: Date): ManilaDateParts {
  const parts = new Intl.DateTimeFormat("en-PH", {
    timeZone: MANILA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value);

  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  };
}

function getManilaOffsetMs(value: Date) {
  const parts = getManilaParts(value);
  const wholeSecond = Math.floor(value.getTime() / 1000) * 1000;
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  ) - wholeSecond;
}

function addManilaCalendarDaysAtEndOfDay(start: Date, days: number) {
  const parts = getManilaParts(start);
  const wallClockAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day + days, 15, 59, 59, 999);
  const initialDate = new Date(wallClockAsUtc);
  return new Date(wallClockAsUtc - getManilaOffsetMs(initialDate));
}

function formatDeadline(deadline: Date) {
  const date = new Intl.DateTimeFormat("en-PH", {
    timeZone: MANILA_TIME_ZONE,
    dateStyle: "long",
  }).format(deadline);
  const time = new Intl.DateTimeFormat("en-PH", {
    timeZone: MANILA_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
  }).format(deadline);
  return `${date}, ${time} PHT`;
}

function getManilaDayNumber(value: Date) {
  const parts = getManilaParts(value);
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS);
}

function getDaysRemaining(deadline: Date, now: Date) {
  return getManilaDayNumber(deadline) - getManilaDayNumber(now);
}

function buildWarningMessage(deadline: Date, daysRemaining: number) {
  return `${WARNING_TITLE}\n\nSubmit your CTC within ${daysRemaining} day(s) — Due ${formatDeadline(deadline)}. Upload the required Grade Report and Certificate of Enrollment, and submit physical originals/CTCs to the SK Office when requested.`;
}

function buildExpiredMessage(deadline: Date) {
  return `${EXPIRED_TITLE}\n\nYour SKEAP requirement submission deadline passed on ${formatDeadline(deadline)}. Your requirements remain flagged as non-compliant. Please contact SK admin; the existing SKEAP probation and review process applies.`;
}

function hasOpenRequirementIssue(
  submission: {
    status: SubmissionStatus;
    coeFileUrl: string;
    gradeFileUrl: string;
  } | null,
) {
  if (!submission) return true;
  if (submission.status === SubmissionStatus.APPROVED) return false;
  if (
    submission.status === SubmissionStatus.AWAITING_PHYSICAL_CTC ||
    submission.status === SubmissionStatus.REJECTED ||
    submission.status === SubmissionStatus.RETURNED_FOR_EDIT
  ) {
    return true;
  }
  return !submission.coeFileUrl.trim() || !submission.gradeFileUrl.trim();
}

export async function syncComplianceDeadlines(options: { granteeId?: string } = {}) {
  const now = new Date();
  const schedules = await prisma.academicTermSchedule.findMany({
    orderBy: { opensAt: "asc" },
    select: { semester: true, opensAt: true, closesAt: true },
  });
  const semester = getSkeapComplianceSemester(schedules, now);
  if (!semester) {
    return { checked: 0, warningsSent: 0, expiredProcessed: 0 };
  }

  const targetSchedule = schedules.find((schedule) => schedule.semester === semester);
  const grantees = await prisma.grantee.findMany({
    where: {
      status: { in: ["ACTIVE", "PROBATIONARY"] },
      user: {
        is: {
          role: "GRANTEE",
          isActive: true,
        },
      },
      ...(options.granteeId ? { id: options.granteeId } : {}),
    },
    select: {
      id: true,
      userId: true,
      complianceDeadlineAt: true,
      complianceDeadlineSemester: true,
      submissions: {
        where: { semester: { equals: semester, mode: "insensitive" } },
        orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
        take: 1,
        select: {
          status: true,
          coeFileUrl: true,
          gradeFileUrl: true,
          submittedAt: true,
          reviewedAt: true,
        },
      },
    },
  });

  let warningsSent = 0;
  let expiredProcessed = 0;

  for (const grantee of grantees) {
    const submission = grantee.submissions[0] ?? null;
    const isNonCompliant = hasOpenRequirementIssue(submission);
    if (!isNonCompliant || (!submission && !targetSchedule)) {
      if (grantee.complianceDeadlineAt || grantee.complianceDeadlineSemester) {
        await prisma.grantee.updateMany({
          where: { id: grantee.id },
          data: { complianceDeadlineAt: null, complianceDeadlineSemester: null },
        });
      }
      continue;
    }

    const windowStart = submission
      ? submission.reviewedAt ?? submission.submittedAt
      : targetSchedule!.opensAt;
    const deadline =
      grantee.complianceDeadlineSemester === semester && grantee.complianceDeadlineAt
        ? grantee.complianceDeadlineAt
        : addManilaCalendarDaysAtEndOfDay(windowStart, 7);
    const hasPersistedDeadline =
      grantee.complianceDeadlineSemester === semester && grantee.complianceDeadlineAt;

    if (!hasPersistedDeadline) {
      await prisma.grantee.updateMany({
        where: { id: grantee.id },
        data: {
          complianceDeadlineAt: deadline,
          complianceDeadlineSemester: semester,
        },
      });
    }

    const cycleKey = encodeURIComponent(`${semester}:${deadline.toISOString()}`);
    if (now.getTime() <= deadline.getTime()) {
      const sourceKey = `skeap-compliance-deadline:${grantee.id}:${cycleKey}`;
      const previous = await prisma.notification.findUnique({
        where: { userId_sourceKey: { userId: grantee.userId, sourceKey } },
        select: { id: true },
      });
      await prisma.notification.upsert({
        where: { userId_sourceKey: { userId: grantee.userId, sourceKey } },
        create: {
          userId: grantee.userId,
          sourceKey,
          message: buildWarningMessage(deadline, getDaysRemaining(deadline, now)),
        },
        update: {
          message: buildWarningMessage(deadline, getDaysRemaining(deadline, now)),
          createdAt: now,
        },
      });
      if (!previous) warningsSent += 1;
    } else {
      const sourceKey = `skeap-compliance-expired:${grantee.id}:${cycleKey}:${deadline.toISOString()}`;
      const previous = await prisma.notification.findUnique({
        where: { userId_sourceKey: { userId: grantee.userId, sourceKey } },
        select: { id: true },
      });
      await prisma.notification.upsert({
        where: { userId_sourceKey: { userId: grantee.userId, sourceKey } },
        create: {
          userId: grantee.userId,
          sourceKey,
          message: buildExpiredMessage(deadline),
        },
        update: { message: buildExpiredMessage(deadline), createdAt: now },
      });
      if (!previous) expiredProcessed += 1;
    }
  }

  return { checked: grantees.length, warningsSent, expiredProcessed };
}
