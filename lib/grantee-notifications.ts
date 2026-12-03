import { prisma } from "@/lib/prisma";
import { getEmailAppBaseUrl } from "@/lib/app-url";
import { createGmailTransporter, sendTransactionalEmail } from "@/lib/broadcast-email";
import {
  detectGranteeTargetTerm,
  getScheduleSemesterForTargetTerm,
} from "@/lib/grantee-semester";

export type GranteeUploadNotificationTrigger =
  | "ADMIN_SETTINGS"
  | "REQUIREMENT_APPROVED"
  | "GRANTEE_APPROVED"
  | "SUBMISSION_OPEN"
  | "DEADLINE_REMINDER";

export type NotifyGranteesToUploadRequirementsInput = {
  targetUserIds?: string[];
  schoolYear?: string;
  semester?: string;
  deadline?: Date | string;
  reminderOffsetDays?: number[];
  now?: Date;
  trigger: GranteeUploadNotificationTrigger;
};

export type GranteeUploadNotificationResult = {
  notified: number;
  emailSent: number;
  skipped: number;
  errors: string[];
};

export async function createSkeapGranteeApprovalNotification({
  applicationId,
  userId,
  academicYear,
  semester,
}: {
  applicationId: string;
  userId: string;
  academicYear: string;
  semester: string;
}) {
  const title = "Congratulations! Your SKEAP Application is Approved";
  const message = `You are now an official Barangay Pico SKEAP Grantee for ${academicYear} (${semester}). Open your Grantee Workspace to view your schedule and responsibilities.`;

  return prisma.notification.createMany({
    data: [{
      userId,
      sourceKey: `skeap-grantee-approval:${applicationId}`,
      message: `${title}\n\n${message}`,
    }],
    skipDuplicates: true,
  });
}

function formatDeadline(value: Date | string | null | undefined) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const formattedDate = new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "Asia/Manila",
  }).format(date);
  const formattedTime = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Manila",
  }).format(date);
  return `${formattedDate} at ${formattedTime} PHT`;
}

function getRequirementsUrl() {
  return new URL("/grantee-dashboard/documents", getEmailAppBaseUrl()).toString();
}

function matchesRequestedTerm(
  target: { schoolYear: string; semester: string },
  schoolYear?: string,
  semester?: string,
) {
  if (schoolYear && target.schoolYear !== schoolYear) return false;
  if (!semester) return true;
  if (target.semester === semester) return true;
  return target.semester === "Annual / School Year" && semester === "First Semester";
}

export async function notifyGranteesToUploadRequirements({
  targetUserIds,
  schoolYear,
  semester,
  deadline,
  reminderOffsetDays,
  now = new Date(),
  trigger,
}: NotifyGranteesToUploadRequirementsInput): Promise<GranteeUploadNotificationResult> {
  const result: GranteeUploadNotificationResult = {
    notified: 0,
    emailSent: 0,
    skipped: 0,
    errors: [],
  };
  const grantees = await prisma.user.findMany({
    where: {
      role: "GRANTEE",
      isActive: true,
      ...(targetUserIds ? { id: { in: targetUserIds } } : {}),
      grantee: { is: { status: { in: ["ACTIVE", "PROBATIONARY"] } } },
    },
    select: { id: true, email: true, emailNotifications: true },
  });
  const schedules = await prisma.academicTermSchedule.findMany({
    select: { id: true, semester: true, opensAt: true, closesAt: true },
  });

  let transporter: ReturnType<typeof createGmailTransporter> | null = null;
  const emailConfigured = Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

  for (const grantee of grantees) {
    try {
      const targetTerm = await detectGranteeTargetTerm(grantee.id);
      if (
        !targetTerm ||
        targetTerm.hasPendingSubmission ||
        targetTerm.hasApprovedSubmission ||
        !matchesRequestedTerm(targetTerm, schoolYear, semester)
      ) {
        result.skipped += 1;
        continue;
      }

      const scheduleSemester = getScheduleSemesterForTargetTerm(targetTerm);
      const targetSchedule = schedules.find((schedule) => schedule.semester === scheduleSemester);
      if (!targetSchedule || targetSchedule.opensAt > now) {
        result.skipped += 1;
        continue;
      }

      const title = `Action Required: Upload ${targetTerm.schoolYear} ${targetTerm.semester} Requirements`;
      const formattedDeadline =
        formatDeadline(targetSchedule.closesAt) ?? formatDeadline(deadline);
      const deadlineClause = formattedDeadline
        ? ` on or before ${formattedDeadline}`
        : "";
      const message = `Your SKEAP requirement submission for ${targetTerm.schoolYear} (${targetTerm.semester}) is now open. Please upload your latest grades and enrollment documents${deadlineClause} to maintain your active scholar standing.`;
      const sourceKeyTrigger = trigger === "DEADLINE_REMINDER" ? trigger : "SUBMISSION_OPEN";
      const offsetStage = reminderOffsetDays?.length
        ? `offset-${[...reminderOffsetDays].sort((a, b) => a - b).join("-")}`
        : "offset-unspecified";
      const stage = sourceKeyTrigger === "DEADLINE_REMINDER" ? offsetStage : "open";
      const deadlineIso = targetSchedule.closesAt.toISOString();
      const sourceKey =
        `requirements-upload:${targetSchedule.id}:${stage}:${deadlineIso}`;
      const dedupeKey =
        `requirements-upload:${grantee.id}:${targetSchedule.id}:${stage}:${deadlineIso}`;
      const notificationMessage = `${title}\n${message}`;
      const existing = await prisma.notification.findFirst({
        where: { userId: grantee.id, message: notificationMessage },
        select: { id: true },
      });
      if (existing) {
        result.skipped += 1;
        continue;
      }
      const created = await prisma.notification.createMany({
        data: [{
          userId: grantee.id,
          sourceKey,
          dedupeKey,
          message: notificationMessage,
        }],
        skipDuplicates: true,
      });
      if (created.count === 0) {
        result.skipped += 1;
        continue;
      }

      result.notified += 1;
      if (!emailConfigured || !grantee.email || !grantee.emailNotifications) continue;

      try {
        transporter ??= createGmailTransporter();
        const requirementsUrl = getRequirementsUrl();
        await sendTransactionalEmail(
          transporter,
          grantee.email,
          title,
          message,
          sourceKey,
          undefined,
          requirementsUrl,
          false,
        );
        result.emailSent += 1;
      } catch (error) {
        console.error(`Failed to email grantee ${grantee.id} about requirement uploads:`, error);
        result.errors.push(`Email delivery failed for grantee ${grantee.id}.`);
      }
    } catch (error) {
      console.error(`Failed to notify grantee ${grantee.id} about requirement uploads:`, error);
      result.errors.push(`Notification failed for grantee ${grantee.id}.`);
    }
  }

  return result;
}
