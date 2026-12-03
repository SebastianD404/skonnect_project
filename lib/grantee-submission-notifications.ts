import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  buildSubmissionReviewEmail,
  createGmailTransporter,
  sendTransactionalEmail,
  type SubmissionReviewEmailStage,
} from "@/lib/broadcast-email";
import { getPhysicalVerificationDeadline } from "@/lib/skeap-waitlist-offers";

type PhysicalCtcNotificationStage = "requested" | "approved";

type GranteeSubmissionNotificationStage = "returned" | "physical-requested" | "fully-cleared";

type GranteeSubmissionNotificationInput = {
  stage: GranteeSubmissionNotificationStage;
  submissionId: string;
  userId: string;
  semester: string;
  verificationDeadline?: string;
  documentLabel?: string;
  reviewerNotes?: string | null;
  createdAt?: Date;
};

type NotificationWriter = Pick<Prisma.TransactionClient["notification"], "upsert">;

export async function writeGranteeSubmissionNotification(
  notification: NotificationWriter,
  {
    stage,
    submissionId,
    userId,
    semester,
    verificationDeadline,
    documentLabel: reviewedDocument = "submission",
    reviewerNotes,
    createdAt = new Date(),
  }: GranteeSubmissionNotificationInput,
) {
  if (stage === "physical-requested" && !verificationDeadline) {
    throw new Error("A verification deadline is required for physical CTC notifications.");
  }
  const title = stage === "returned"
    ? `Action Required: Update ${semester} ${reviewedDocument}`
    : stage === "physical-requested"
      ? "Action Required: Submit Original / CTC"
      : "SKEAP Requirements Fully Approved";
  const stageMessage = stage === "returned"
    ? `Your ${semester} ${reviewedDocument} was returned for edits.`
    : stage === "physical-requested"
      ? `Your digital documents for ${semester} have passed initial review. To complete your final verification, please present your physical original / Certified True Copy (CTC) documents at the Barangay Pico SK Office on or before ${verificationDeadline}.`
      : `Your physical Original / CTC documents for ${semester} have been verified. Your SKEAP requirements are now fully approved.`;
  const trimmedNotes = reviewerNotes?.trim() || "";
  const message = [
    title,
    stageMessage,
    trimmedNotes ? `REVIEWER NOTES\n${trimmedNotes}` : "",
  ].filter(Boolean).join("\n\n");
  const sourceKey = stage === "returned"
    ? `submission:${submissionId}:review-returned:${createdAt.toISOString()}`
    : `submission:${submissionId}:${stage}`;

  await notification.upsert({
    where: { userId_sourceKey: { userId, sourceKey } },
    create: { userId, sourceKey, message, isRead: false },
    update: { message, isRead: false, readAt: null },
  });

  return { sourceKey, title, message };
}

type PhysicalCtcNotificationInput = {
  stage: PhysicalCtcNotificationStage;
  submissionId: string;
  userId: string;
  granteeFullName: string;
  email: string;
  semester: string;
  reviewerNotes?: string | null;
};

type SubmissionReviewEmailInput = {
  stage: "returned" | "physical-requested" | "fully-cleared";
  submissionId: string;
  granteeFullName: string;
  email: string;
  semester: string;
  verificationDeadline?: string;
  documentLabel?: string;
  reviewerNotes?: string | null;
};

export type SubmissionReviewEmailDelivery = {
  emailSent: boolean;
  emailRecipient: string | null;
  emailError: string | null;
};

export async function sendGranteeSubmissionReviewEmailWithStatus({
  stage,
  submissionId,
  granteeFullName,
  email,
  semester,
  verificationDeadline,
  documentLabel,
  reviewerNotes,
}: SubmissionReviewEmailInput): Promise<SubmissionReviewEmailDelivery> {
  const recipient = email.trim();
  if (!recipient) {
    return {
      emailSent: false,
      emailRecipient: null,
      emailError: "No email address is available for this grantee.",
    };
  }
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    return {
      emailSent: false,
      emailRecipient: recipient,
      emailError: "Email service is not configured.",
    };
  }

  try {
    const emailStage: SubmissionReviewEmailStage =
      stage === "returned"
        ? "RETURNED_FOR_EDITS"
        : stage === "physical-requested"
          ? "FOR_PHYSICAL_CTC"
          : "FULLY_CLEARED";
    const template = buildSubmissionReviewEmail({
      stage: emailStage,
      granteeFullName,
      semesterLabel: semester,
      verificationDeadline,
      documentLabel,
      reviewerNotes: reviewerNotes?.trim() || "",
    });
    const transporter = createGmailTransporter();
    await sendTransactionalEmail(
      transporter,
      recipient,
      template.subject,
      template.text,
      `submission-${submissionId}-${stage}`,
      template.html,
    );
    return { emailSent: true, emailRecipient: recipient, emailError: null };
  } catch (error) {
    return {
      emailSent: false,
      emailRecipient: recipient,
      emailError: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function sendGranteeSubmissionReviewEmail(
  input: SubmissionReviewEmailInput,
): Promise<string[]> {
  const result = await sendGranteeSubmissionReviewEmailWithStatus(input);
  return result.emailError ? [`Email notification failed: ${result.emailError}`] : [];
}

export async function notifyGranteePhysicalCtcStatus({
  stage,
  submissionId,
  userId,
  granteeFullName,
  email,
  semester,
  reviewerNotes,
}: PhysicalCtcNotificationInput): Promise<string[]> {
  const isRequest = stage === "requested";
  const notificationStage = isRequest ? "physical-requested" : "fully-cleared";
  const errors: string[] = [];
  let verificationDeadline: string | undefined;

  if (isRequest) {
    try {
      const deadline = await getPhysicalVerificationDeadline();
      verificationDeadline = `${deadline.formattedDeadline} PHT`;
    } catch (error) {
      return [
        `Physical verification deadline could not be resolved: ${error instanceof Error ? error.message : String(error)}`,
      ];
    }
  }

  try {
    await writeGranteeSubmissionNotification(prisma.notification, {
      stage: notificationStage,
      submissionId,
      userId,
      semester,
      verificationDeadline,
      reviewerNotes,
    });
  } catch (error) {
    errors.push(`In-app notification failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  errors.push(...await sendGranteeSubmissionReviewEmail({
    stage: notificationStage,
    submissionId,
    granteeFullName,
    email,
    semester,
    verificationDeadline,
    reviewerNotes: reviewerNotes?.trim() || "",
  }));

  return errors;
}
