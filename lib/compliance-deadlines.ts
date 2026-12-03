import { SubmissionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSkeapComplianceSemester } from "@/lib/skeap-compliance-probation";
import { createUserNotification } from "@/lib/user-notifications";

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
  return `Submit your CTC within ${daysRemaining} day(s) — Due ${formatDeadline(deadline)}. Upload the required Grade Report and Certificate of Enrollment, and submit physical originals/CTCs to the SK Office when requested.`;
}

function buildExpiredMessageBody(deadline: Date, semester: string) {
  return `Your SKEAP requirement submission deadline for ${semester} passed on ${formatDeadline(deadline)}. Your requirements remain flagged as non-compliant. Please contact SK admin; the existing SKEAP probation and review process applies.`;
}

function buildExpiredMessage(deadline: Date, semester: string) {
  return `${EXPIRED_TITLE}\n\n${buildExpiredMessageBody(deadline, semester)}`;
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
    select: { id: true, semester: true, opensAt: true, closesAt: true },
  });
  const semester = getSkeapComplianceSemester(schedules, now);
  if (!semester) {
    return { checked: 0, warningsSent: 0, expiredProcessed: 0 };
  }

  const targetSchedule = schedules.find((schedule) => schedule.semester === semester);
  if (!targetSchedule) {
    return { checked: 0, warningsSent: 0, expiredProcessed: 0 };
  }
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
        },
      },
    },
  });

  let warningsSent = 0;
  let expiredProcessed = 0;
  const processedWarningGroups = new Set<string>();
  const processedExpiredGroups = new Set<string>();

  for (const grantee of grantees) {
    const submission = grantee.submissions[0] ?? null;
    const isNonCompliant = hasOpenRequirementIssue(submission);
    if (!isNonCompliant) {
      if (grantee.complianceDeadlineAt || grantee.complianceDeadlineSemester) {
        await prisma.grantee.updateMany({
          where: { id: grantee.id },
          data: { complianceDeadlineAt: null, complianceDeadlineSemester: null },
        });
      }
      continue;
    }

    const deadline = targetSchedule.closesAt;
    const hasPersistedDeadline =
      grantee.complianceDeadlineSemester === semester &&
      grantee.complianceDeadlineAt?.getTime() === deadline.getTime();

    if (!hasPersistedDeadline) {
      await prisma.grantee.updateMany({
        where: { id: grantee.id },
        data: {
          complianceDeadlineAt: deadline,
          complianceDeadlineSemester: semester,
        },
      });
    }

    if (now.getTime() <= deadline.getTime()) {
      const groupKey = `${grantee.userId}\0${targetSchedule.id}`;
      if (processedWarningGroups.has(groupKey)) continue;
      processedWarningGroups.add(groupKey);

      const deadlineIso = deadline.toISOString();
      const sourceKey =
        `skeap-compliance-deadline:${grantee.userId}:${targetSchedule.id}:${encodeURIComponent(deadlineIso)}`;
      const dedupeKey = `ctc-deadline:${grantee.userId}:${targetSchedule.id}:${deadlineIso}`;
      const message = `\n${buildWarningMessage(deadline, getDaysRemaining(deadline, now))}`;
      const existing = await prisma.notification.findUnique({ where: { dedupeKey } });
      if (!existing) {
        const identical = await prisma.notification.findFirst({
          where: { userId: grantee.userId, message: `${WARNING_TITLE}\n${message}` },
          select: { id: true },
        });
        if (!identical) {
          await createUserNotification({
            userId: grantee.userId,
            title: WARNING_TITLE,
            message,
            referenceId: sourceKey,
            dedupeKey,
          });
          warningsSent += 1;
        }
      }
    } else {
      const groupKey = `${grantee.userId}\0${targetSchedule.id}`;
      if (processedExpiredGroups.has(groupKey)) continue;
      processedExpiredGroups.add(groupKey);

      const message = buildExpiredMessage(deadline, targetSchedule.semester);
      const dedupeKey =
        `skeap-compliance-expired:${grantee.userId}:${targetSchedule.id}:${deadline.toISOString()}`;
      const previous = await prisma.notification.findFirst({
        where: {
          userId: grantee.userId,
          OR: [
            { message },
            {
              message: {
                contains: `${EXPIRED_TITLE}\n\nYour SKEAP requirement submission deadline passed on ${formatDeadline(deadline)}.`,
              },
            },
          ],
        },
        select: { id: true },
      });
      const existing = await prisma.notification.findUnique({ where: { dedupeKey } });
      if (!previous && !existing) {
        const sourceKey =
          `skeap-compliance-expired:${grantee.userId}:${targetSchedule.id}:${encodeURIComponent(deadline.toISOString())}`;
        await createUserNotification({
          userId: grantee.userId,
          title: EXPIRED_TITLE,
          message: `\n${buildExpiredMessageBody(deadline, targetSchedule.semester)}`,
          referenceId: sourceKey,
          dedupeKey,
        });
        expiredProcessed += 1;
      }
    }
  }

  return { checked: grantees.length, warningsSent, expiredProcessed };
}
