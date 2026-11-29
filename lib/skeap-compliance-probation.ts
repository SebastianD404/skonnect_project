import { Prisma, SubmissionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createGmailTransporter, sendTransactionalEmail } from "@/lib/broadcast-email";
import { downgradeInactiveGranteeRole } from "@/lib/grantee-role";
import { refreshActiveGranteesMV } from "@/lib/active-grantees-mv";
import { dispatchSkeapRevocationNotification } from "@/lib/skeap-revocation-notification";

export const DEFAULT_COMPLIANCE_PROBATION_DAYS = 30;
export const MAX_COMPLIANCE_PROBATION_DAYS = 365;
export const GRANTEE_COMPLIANCE_SETTINGS_KEY = "grantee_compliance_probation";

const MANILA_TIME_ZONE = "Asia/Manila";
const RESUBMISSION_STATUSES: SubmissionStatus[] = [
  SubmissionStatus.REJECTED,
  SubmissionStatus.RETURNED_FOR_EDIT,
];

type SettingsClient = typeof prisma | Prisma.TransactionClient;

type ComplianceSubmission = {
  coeFileUrl: string;
  gradeFileUrl: string;
  status: SubmissionStatus;
  coeStatus: SubmissionStatus;
  gradesStatus: SubmissionStatus;
};

function getManilaParts(value: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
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

function getTimeZoneOffsetMs(value: Date) {
  const parts = getManilaParts(value);
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  ) - value.getTime();
}

export function computeComplianceProbationDeadline(fromDate: Date, days: number) {
  if (!Number.isInteger(days) || days < 1 || days > MAX_COMPLIANCE_PROBATION_DAYS) {
    throw new RangeError(`Compliance probation days must be an integer between 1 and ${MAX_COMPLIANCE_PROBATION_DAYS}.`);
  }
  if (Number.isNaN(fromDate.getTime())) {
    throw new RangeError("Compliance probation start date must be valid.");
  }

  const start = getManilaParts(fromDate);
  const wallClockAsUtc = Date.UTC(start.year, start.month - 1, start.day + days, 17);
  let timestamp = wallClockAsUtc;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    timestamp = wallClockAsUtc - getTimeZoneOffsetMs(new Date(timestamp));
  }
  return new Date(timestamp);
}

export function formatComplianceProbationDeadline(deadline: Date) {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: MANILA_TIME_ZONE,
    dateStyle: "long",
    timeStyle: "short",
  }).format(deadline);
  return `${formatted} PHT`;
}

export function getComplianceProbationCountdown(deadline: Date, now = new Date()) {
  const remainingMs = deadline.getTime() - now.getTime();
  if (remainingMs <= 0) return "Expired";

  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h remaining`;
  if (hours > 0) return `${hours}h ${minutes}m remaining`;
  return `${minutes}m remaining`;
}

export function isSkeapSubmissionNonCompliant(submission?: ComplianceSubmission | null) {
  return (
    !submission ||
    !submission.coeFileUrl.trim() ||
    !submission.gradeFileUrl.trim() ||
    RESUBMISSION_STATUSES.includes(submission.status) ||
    RESUBMISSION_STATUSES.includes(submission.coeStatus) ||
    RESUBMISSION_STATUSES.includes(submission.gradesStatus)
  );
}

export function hasRejectedSkeapRequirements(submission?: ComplianceSubmission | null) {
  return Boolean(
    submission &&
      (
        RESUBMISSION_STATUSES.includes(submission.status) ||
        RESUBMISSION_STATUSES.includes(submission.coeStatus) ||
        RESUBMISSION_STATUSES.includes(submission.gradesStatus)
      ),
  );
}

export function getSkeapComplianceSemester(
  schedules: Array<{ semester: string; opensAt: Date; closesAt: Date }>,
  now = new Date(),
) {
  const activeSchedule = schedules.find(
    (schedule) => schedule.opensAt <= now && schedule.closesAt >= now,
  );
  if (activeSchedule) return activeSchedule.semester;

  return [...schedules]
    .filter((schedule) => schedule.closesAt < now)
    .sort((left, right) => right.closesAt.getTime() - left.closesAt.getTime())[0]?.semester ?? null;
}

export async function getGranteeComplianceProbationDays(client: SettingsClient = prisma) {
  const setting = await client.adminSettings.findUnique({
    where: { key: GRANTEE_COMPLIANCE_SETTINGS_KEY },
    select: { granteeComplianceProbationDays: true },
  });
  return setting?.granteeComplianceProbationDays ?? DEFAULT_COMPLIANCE_PROBATION_DAYS;
}

export async function setGranteeComplianceProbationDays(
  days: number,
  client: SettingsClient = prisma,
) {
  if (!Number.isInteger(days) || days < 1 || days > MAX_COMPLIANCE_PROBATION_DAYS) {
    throw new RangeError(`Compliance probation days must be an integer between 1 and ${MAX_COMPLIANCE_PROBATION_DAYS}.`);
  }

  return client.adminSettings.upsert({
    where: { key: GRANTEE_COMPLIANCE_SETTINGS_KEY },
    create: {
      key: GRANTEE_COMPLIANCE_SETTINGS_KEY,
      granteeComplianceProbationDays: days,
    },
    update: { granteeComplianceProbationDays: days },
  });
}

async function findLatestSubmissionForTerm(
  client: SettingsClient,
  granteeId: string,
  semester: string,
) {
  return client.submission.findFirst({
    where: {
      granteeId,
      semester: { equals: semester, mode: "insensitive" },
    },
    orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
    select: {
      coeFileUrl: true,
      gradeFileUrl: true,
      status: true,
      coeStatus: true,
      gradesStatus: true,
    },
  });
}

export async function syncSkeapComplianceProbation({
  semester,
  userId,
  allowEarlyProbation = false,
  now = new Date(),
}: {
  semester: string | null;
  userId?: string;
  allowEarlyProbation?: boolean;
  now?: Date;
}) {
  const probationDays = await getGranteeComplianceProbationDays();
  const currentSemester = semester?.trim() || null;
  const termSchedule = currentSemester
    ? await prisma.academicTermSchedule.findFirst({
        where: { semester: { equals: currentSemester, mode: "insensitive" } },
        select: { opensAt: true, closesAt: true },
      })
    : null;
  const termDeadlinePassed = Boolean(termSchedule && termSchedule.closesAt <= now);

  const grantees = await prisma.grantee.findMany({
    where: {
      status: { in: ["ACTIVE", "PROBATIONARY"] },
      ...(userId ? { userId } : {}),
    },
    select: {
      id: true,
      userId: true,
      status: true,
      complianceProbationDeadlineAt: true,
      complianceProbationSemester: true,
      user: {
        select: {
          fullName: true,
          email: true,
          emailNotifications: true,
        },
      },
      submissions: {
        ...(currentSemester
          ? { where: { semester: { equals: currentSemester, mode: "insensitive" } } }
          : {}),
        orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
        take: 1,
        select: {
          coeFileUrl: true,
          gradeFileUrl: true,
          status: true,
          coeStatus: true,
          gradesStatus: true,
        },
      },
    },
  });

  let started = 0;
  let cleared = 0;
  let revoked = 0;
  let transporter: ReturnType<typeof createGmailTransporter> | null = null;
  const emailConfigured = Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

  for (const grantee of grantees) {
    const currentSubmission = currentSemester ? grantee.submissions[0] ?? null : null;
    const currentDeadline = grantee.complianceProbationDeadlineAt;
    let deadline = currentDeadline;
    let probationSemester = grantee.complianceProbationSemester ?? currentSemester;

    if (currentDeadline) {
      if (!probationSemester) continue;
      const trackedSemester = probationSemester;
      const trackedSubmission = trackedSemester === currentSemester
        ? currentSubmission
        : await findLatestSubmissionForTerm(prisma, grantee.id, trackedSemester);
      if (!isSkeapSubmissionNonCompliant(trackedSubmission)) {
        const clearedResult = await prisma.$transaction(async (tx) => {
          const latestSubmission = await findLatestSubmissionForTerm(
            tx,
            grantee.id,
            trackedSemester,
          );
          if (isSkeapSubmissionNonCompliant(latestSubmission)) return 0;
          const result = await tx.grantee.updateMany({
            where: {
              id: grantee.id,
              status: { in: ["ACTIVE", "PROBATIONARY"] },
              complianceProbationDeadlineAt: currentDeadline,
              complianceProbationSemester: grantee.complianceProbationSemester,
            },
            data: {
              complianceProbationDeadlineAt: null,
              complianceProbationSemester: null,
            },
          });
          return result.count;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        cleared += clearedResult;
        continue;
      }
    } else {
      if (!currentSemester || !isSkeapSubmissionNonCompliant(currentSubmission)) continue;
      if (
        !allowEarlyProbation &&
        termSchedule?.opensAt &&
        termSchedule.opensAt > now
      ) {
        continue;
      }
      if (
        !allowEarlyProbation &&
        !termDeadlinePassed &&
        !hasRejectedSkeapRequirements(currentSubmission)
      ) {
        continue;
      }

      const newDeadline = computeComplianceProbationDeadline(now, probationDays);
      deadline = newDeadline;
      probationSemester = currentSemester;
      const sourceKey = `skeap-compliance-probation:${grantee.id}:${newDeadline.toISOString()}`;
      const startedResult = await prisma.$transaction(async (tx) => {
        const latestSubmission = await findLatestSubmissionForTerm(tx, grantee.id, currentSemester);
        if (!isSkeapSubmissionNonCompliant(latestSubmission)) return false;
        const claim = await tx.grantee.updateMany({
          where: {
            id: grantee.id,
            status: { in: ["ACTIVE", "PROBATIONARY"] },
            complianceProbationDeadlineAt: null,
            complianceProbationSemester: null,
          },
          data: {
            complianceProbationDeadlineAt: newDeadline,
            complianceProbationSemester: currentSemester,
          },
        });
        if (claim.count !== 1) return false;

        const title = "Action Required: SKEAP Compliance Probation Notice";
        const message = `You have been marked Non-Compliant for missing SKEAP requirements. Please complete and upload all required documents within ${probationDays} days (on or before ${formatComplianceProbationDeadline(newDeadline)}). Failure to comply by this deadline will result in your removal from the SKEAP scholarship program.`;
        await tx.notification.upsert({
          where: { userId_sourceKey: { userId: grantee.userId, sourceKey } },
          create: {
            userId: grantee.userId,
            sourceKey,
            message: `${title}\n\n${message}`,
          },
          update: { message: `${title}\n\n${message}` },
        });
        return true;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      if (!startedResult) continue;
      started += 1;

      if (emailConfigured && grantee.user.email && grantee.user.emailNotifications) {
        const title = "Action Required: SKEAP Compliance Probation Notice";
        const message = `You have been marked Non-Compliant for missing SKEAP requirements. Please complete and upload all required documents within ${probationDays} days (on or before ${formatComplianceProbationDeadline(newDeadline)}). Failure to comply by this deadline will result in your removal from the SKEAP scholarship program.`;
        try {
          transporter ??= createGmailTransporter();
          await sendTransactionalEmail(
            transporter,
            grantee.user.email,
            title,
            message,
            sourceKey,
          );
        } catch (error) {
          console.error("Failed to email a grantee about SKEAP compliance probation:", {
            granteeId: grantee.id,
            error,
          });
        }
      }
    }

    const activeDeadline = deadline;
    const activeProbationSemester = probationSemester;
    if (
      !activeDeadline ||
      !activeProbationSemester ||
      activeDeadline.getTime() > now.getTime()
    ) {
      continue;
    }

    const reason = `Failed to comply with requirements within the ${probationDays}-day probation window`;
    const revocationSourceKey = `skeap-compliance-revoked:${grantee.id}:${activeDeadline.toISOString()}`;
    const didRevoke = await prisma.$transaction(async (tx) => {
      const latestSubmission = await findLatestSubmissionForTerm(
        tx,
        grantee.id,
        activeProbationSemester,
      );
      if (!isSkeapSubmissionNonCompliant(latestSubmission)) {
        await tx.grantee.updateMany({
          where: {
            id: grantee.id,
            status: { in: ["ACTIVE", "PROBATIONARY"] },
            complianceProbationDeadlineAt: activeDeadline,
            complianceProbationSemester: grantee.complianceProbationSemester,
          },
          data: {
            complianceProbationDeadlineAt: null,
            complianceProbationSemester: null,
          },
        });
        return false;
      }

      const transition = await tx.grantee.updateMany({
        where: {
          id: grantee.id,
          status: { in: ["ACTIVE", "PROBATIONARY"] },
          complianceProbationDeadlineAt: activeDeadline,
          complianceProbationSemester:
            currentDeadline ? grantee.complianceProbationSemester : activeProbationSemester,
        },
        data: {
          status: "REVOKED",
          dateRemoved: now,
          revocationReason: reason,
          revocationNotes: null,
          remarks: reason,
          isPermanentlyDisqualified: false,
          revocationNotificationStatus: grantee.user.email ? "PENDING" : "NOT_REQUIRED",
          revocationNotificationAttempts: 0,
          revocationNotificationError: null,
          revocationNotificationSentAt: null,
        },
      });
      if (transition.count !== 1) return false;

      await tx.submission.updateMany({
        where: {
          granteeId: grantee.id,
          status: {
            in: [
              SubmissionStatus.DRAFT,
              SubmissionStatus.PENDING,
              SubmissionStatus.AWAITING_PHYSICAL_CTC,
              SubmissionStatus.RETURNED_FOR_EDIT,
              SubmissionStatus.REJECTED,
            ],
          },
        },
        data: {
          status: SubmissionStatus.REMOVED,
          reviewNotes: reason,
          reviewedAt: now,
        },
      });
      await downgradeInactiveGranteeRole(tx, grantee.userId);
      const title = "Official Notice: SKEAP Scholarship Discontinuance";
      await tx.notification.upsert({
        where: {
          userId_sourceKey: {
            userId: grantee.userId,
            sourceKey: revocationSourceKey,
          },
        },
        create: {
          userId: grantee.userId,
          sourceKey: revocationSourceKey,
          message: `${title}\n\nYour SKEAP scholarship has been discontinued. Reason: ${reason}.`,
        },
        update: {
          message: `${title}\n\nYour SKEAP scholarship has been discontinued. Reason: ${reason}.`,
        },
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (!didRevoke) continue;
    revoked += 1;
    if (grantee.user.email) {
      await dispatchSkeapRevocationNotification({
        granteeId: grantee.id,
        recipient: {
          email: grantee.user.email,
          fullName: grantee.user.fullName,
        },
        reason,
        additionalNotes: null,
        isPermanentlyDisqualified: false,
      });
    }
  }

  if (revoked > 0) {
    await refreshActiveGranteesMV();
  }

  return { probationDays, started, cleared, revoked };
}
