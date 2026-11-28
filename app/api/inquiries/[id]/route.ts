import { NextRequest, NextResponse } from "next/server";
import { AccountingPayoutStatus, Prisma, Role, SubmissionStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import { ensureProfile } from "@/lib/auth";
import { logAuditEvent, writeAuditLog } from "@/lib/audit/logger";
import { ensureThreadMessage } from "@/lib/inquiries/thread";
import { areRequiredSkeapDocumentsPreScreened, normalizeUploadedFiles } from "@/lib/skeap-upload";
import { getSkeapCapacitySnapshot, lockSkeapCapacity } from "@/lib/skeap-capacity";
import { GRANTEE_PLACEHOLDER_SCHOOL, GRANTEE_PLACEHOLDER_YEAR_LEVEL } from "@/lib/grantee-profile";
import { normalizeSkeapSchoolName } from "@/lib/skeap-school";
import { refreshSkeapApplicationsAdminView } from "@/lib/application-admin-view-refresh";
import { refreshActiveGranteesMV } from "@/lib/active-grantees-mv";
import {
  createSkeapGranteeApprovalNotification,
  notifyGranteesToUploadRequirements,
} from "@/lib/grantee-notifications";
import { resolveGranteeEntryTerm } from "@/lib/grantee-semester";
import { getSkeapGrantAmount } from "@/lib/skeap-payout";
import {
  createGmailTransporter,
  getSkeapDashboardUrl,
  sendGranteeApprovalEmail,
  sendTransactionalEmail,
} from "@/lib/broadcast-email";
import { getCurrentAcademicSemester } from "@/lib/semester-progress";
import {
  buildPhysicalVerificationNoticeBody,
  PHYSICAL_CROSS_MATCHING_TITLE,
} from "@/lib/skeap-physical-verification";
import {
  getSkeapWaitlistOfferDays,
  getWaitlistOfferExpiresAt,
} from "@/lib/skeap-waitlist-offers";

interface AttachedFileNote {
  fileId: string;
  documentLabel?: string;
  fileName: string;
  fileUrl: string;
  fileType: string;
  adminRemark: string;
}

interface ReviewMessage {
  id: string;
  role: "admin" | "applicant";
  createdAt: string;
  text: string;
  action?: "return";
  eventType?: "RESUBMISSION";
  attachments?: AttachedFileNote[];
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

async function authorizeReviewUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const appUser = await ensureProfile(user);
  if (!appUser) {
    return { error: NextResponse.json({ error: "User not found" }, { status: 401 }) };
  }

  if (appUser.role !== "SK_OFFICIAL" && appUser.role !== "SUPER_ADMIN") {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  return { user: appUser };
}

function isValidAttachedFileNote(value: unknown): value is AttachedFileNote {
  if (typeof value !== "object" || value === null) return false;
  const note = value as Record<string, unknown>;
  return (
    typeof note.fileId === "string" &&
    typeof note.fileName === "string" &&
    typeof note.fileUrl === "string" &&
    typeof note.fileType === "string" &&
    typeof note.adminRemark === "string" &&
    (note.documentLabel === undefined || typeof note.documentLabel === "string")
  );
}

function isValidReviewMessage(value: unknown): value is ReviewMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Record<string, unknown>;
  if (message.role !== "admin" && message.role !== "applicant") return false;
  if (typeof message.id !== "string" || typeof message.createdAt !== "string") return false;
  if (typeof message.text !== "string") return false;
  if (message.action !== undefined && message.action !== "return") return false;
  if (message.eventType !== undefined && message.eventType !== "RESUBMISSION") return false;
  if (message.attachments !== undefined) {
    if (!Array.isArray(message.attachments)) return false;
    if (!message.attachments.every(isValidAttachedFileNote)) return false;
  }
  return true;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const auth = await authorizeReviewUser();
    if ("error" in auth) {
      return auth.error;
    }

    const appUser = auth.user;
    const body = await request.json();
    const action = String(body.action ?? "").trim();
    const text = String(body.text ?? "").trim();
    const physicalDocumentsConfirmed = body.physicalDocumentsConfirmed === true;
    const attachments = Array.isArray(body.attachments)
      ? body.attachments.filter(isValidAttachedFileNote)
      : [];

    if (!id) {
      return NextResponse.json({ error: "Missing inquiry id" }, { status: 400 });
    }

    if (action !== "message" && action !== "reply" && action !== "resolve" && action !== "reopen" && action !== "approve" && action !== "prequalify" && action !== "return") {
      return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
    }

    if ((action === "message" || action === "reply" || action === "return") && !text && attachments.length === 0) {
      return NextResponse.json({ error: "Message text or attachments are required" }, { status: 400 });
    }
    if (action === "return" && !text) {
      return NextResponse.json({ error: "Required corrections are needed to return this application" }, { status: 400 });
    }
    if (action === "approve" && !physicalDocumentsConfirmed) {
      return NextResponse.json({ error: "Physical document confirmation is required before approval." }, { status: 400 });
    }

    let physicalVerificationDeadline: Date | null = null;
    if (action === "prequalify") {
      const requestedDeadline = body.physicalVerificationDeadline;
      if (requestedDeadline !== undefined && (
        typeof requestedDeadline !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(requestedDeadline) ||
        Number.isNaN(Date.parse(requestedDeadline))
      )) {
        return NextResponse.json({ error: "Physical verification deadline must be an ISO timestamp." }, { status: 400 });
      }
      const now = new Date();
      physicalVerificationDeadline = typeof requestedDeadline === "string"
        ? new Date(requestedDeadline)
        : getWaitlistOfferExpiresAt(now, await getSkeapWaitlistOfferDays());
      if (physicalVerificationDeadline.getTime() <= now.getTime()) {
        return NextResponse.json({ error: "Physical verification deadline must be in the future." }, { status: 400 });
      }
    }

    const inquiry = await prisma.inquiry.findUnique({
      where: { id },
      select: {
        reviewThread: true,
        message: true,
        createdAt: true,
        userId: true,
        user: { select: { email: true } },
        application: {
          select: {
            id: true,
            school: true,
            yearLevel: true,
            applicantName: true,
            emailAddress: true,
            submittedAt: true,
          },
        },
      },
    });

    if (!inquiry) {
      return NextResponse.json({ error: "Inquiry not found" }, { status: 404 });
    }

    const existingThread = (Array.isArray(inquiry.reviewThread)
      ? inquiry.reviewThread.filter(isValidReviewMessage)
      : []) as unknown as ReviewMessage[];

    const message: ReviewMessage = {
      id: `admin-${Date.now()}`,
      role: "admin",
      createdAt: new Date().toISOString(),
      text: action === "approve" && !text
        ? "Physical documents confirmed. Application approved."
        : action === "prequalify" && physicalVerificationDeadline
          ? buildPhysicalVerificationNoticeBody(physicalVerificationDeadline)
          : text,
      action: action === "return" ? "return" : undefined,
      attachments: attachments.length > 0 ? attachments : undefined,
    };

    const isStatusOnlyAction = action === "resolve" || action === "reopen";
    const updatedThread = (isStatusOnlyAction ? existingThread : [message, ...existingThread]) as unknown as Prisma.InputJsonArray;

    const updateData: {
      reviewThread: Prisma.InputJsonValue;
      response?: string;
      respondedAt?: Date;
      isResolved?: boolean;
      reviewStatus?: string;
      lastUpdatedBy?: string;
    } = {
      reviewThread: updatedThread,
    };

    if (action === "message") {
      updateData.response = message.text;
      updateData.respondedAt = new Date();
      updateData.lastUpdatedBy = "admin";
    }

    if (action === "reply") {
      updateData.response = message.text;
      updateData.respondedAt = new Date();
      updateData.lastUpdatedBy = "admin";
    }

    if (action === "resolve") {
      updateData.isResolved = true;
      updateData.lastUpdatedBy = "admin";
    }

    if (action === "reopen") {
      updateData.isResolved = false;
      updateData.lastUpdatedBy = "admin";
    }

    if (action === "return") {
      updateData.reviewStatus = "Returned";
      updateData.response = message.text;
      updateData.respondedAt = new Date();
      updateData.isResolved = true;
      updateData.lastUpdatedBy = "admin";
    }

    if (action === "prequalify") {
      updateData.reviewStatus = "PRE_QUALIFIED";
      updateData.response = message.text;
      updateData.respondedAt = new Date();
      updateData.isResolved = false;
      updateData.lastUpdatedBy = "admin";
    }

    const { updatedInquiry, approvalTerm } = await prisma.$transaction(async (tx) => {
      let capacitySnapshot: Awaited<ReturnType<typeof getSkeapCapacitySnapshot>> | null = null;
      let approvalTerm: { academicYear: string; semester: string } | null = null;
      if (action === "approve") {
        await lockSkeapCapacity(tx);
        capacitySnapshot = await getSkeapCapacitySnapshot(tx);
      }
      const currentInquiry = await tx.inquiry.findUnique({
        where: { id },
        select: {
          reviewThread: true,
          message: true,
          createdAt: true,
          userId: true,
          reviewStatus: true,
          application: {
            select: {
              id: true,
              userId: true,
              status: true,
              school: true,
              currentCourse: true,
              yearLevel: true,
              applicantName: true,
              uploadedFiles: true,
              user: {
                select: {
                  grantee: {
                    select: {
                      status: true,
                      entryAcademicYear: true,
                      entrySemester: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

      if (action === "return") {
        const currentReviewStatus = String(currentInquiry?.reviewStatus || "").toLowerCase();
        const currentApplicationStatus = currentInquiry?.application?.status;
        if (
          !currentInquiry ||
          !currentInquiry.application?.id ||
          !(/pending|resubmitted|resubmit|pre.?qual/.test(currentReviewStatus)) ||
          (currentApplicationStatus !== "PENDING" &&
            currentApplicationStatus !== "RETURNED_FOR_EDIT" &&
            currentApplicationStatus !== SubmissionStatus.PRE_QUALIFIED)
        ) {
          throw new Error("This application is no longer eligible to be returned for edits.");
        }
      }

      if (action === "prequalify") {
        const currentReviewStatus = String(currentInquiry?.reviewStatus || "").toLowerCase();
        const currentApplicationStatus = currentInquiry?.application?.status;
        if (
          !currentInquiry?.application?.id ||
          !(/pending|resubmitted|resubmit/.test(currentReviewStatus)) ||
          (currentApplicationStatus !== SubmissionStatus.PENDING &&
            currentApplicationStatus !== SubmissionStatus.RETURNED_FOR_EDIT)
        ) {
          throw new Error("This application is no longer eligible for pre-qualification.");
        }

        if (!areRequiredSkeapDocumentsPreScreened(currentInquiry.application.uploadedFiles)) {
          throw new Error("All required online documents must be pre-screened before pre-qualification.");
        }
      }

      if (action === "approve" && currentInquiry?.application?.status !== SubmissionStatus.PRE_QUALIFIED) {
        throw new Error("Only pre-qualified applications can be approved.");
      }
      if (
        action === "approve" &&
        !areRequiredSkeapDocumentsPreScreened(currentInquiry?.application?.uploadedFiles)
      ) {
        throw new Error("All required online documents must be pre-screened before pre-qualification.");
      }

      if (action === "approve" && currentInquiry?.application?.user.grantee?.status === "GRADUATED") {
        throw new Error("GRANTEE_ARCHIVED");
      }
      if (action === "approve" && currentInquiry?.application?.status === "WAITLISTED") {
        throw new Error("Waitlisted applications must be promoted from the waitlist before approval.");
      }

      let approvalStatus: "APPROVED" | "WAITLISTED" | undefined;
      let approvalMessage = message;
      let waitlistPosition: number | null = null;
      if (action === "approve") {
        if (!currentInquiry?.application?.id || !currentInquiry.application.userId || !capacitySnapshot) {
          throw new Error("The linked SKEAP application could not be found.");
        }
        const granteeStatus = currentInquiry.application.user.grantee?.status;
        const alreadyHasScholarSlot = granteeStatus === "ACTIVE" || granteeStatus === "PROBATIONARY";
        if (currentInquiry.application.status === "APPROVED" && alreadyHasScholarSlot) {
          approvalStatus = "APPROVED";
        } else {
          const applicantCapacity = await getSkeapCapacitySnapshot(tx, currentInquiry.application.userId);
          approvalStatus = applicantCapacity.isFull ? "WAITLISTED" : "APPROVED";
        }
        if (approvalStatus === "WAITLISTED") {
          waitlistPosition = (await tx.skeapApplication.count({ where: { status: "WAITLISTED" } })) + 1;
        }
        const applicantName = currentInquiry.application.applicantName || "Applicant";
        const approvalText = approvalStatus === "WAITLISTED"
          ? `Dear ${applicantName}, your physical Certified True Copies were verified at Barangay Pico Hall. SKEAP scholarship capacity is currently full, so your application has been placed on the official waitlist. You will be contacted if a slot becomes available.`
          : `Dear ${applicantName}, your physical Certified True Copies were verified at Barangay Pico Hall and your SKEAP application has been approved. You have been granted an active scholarship slot for Barangay Pico. Please check your portal for next steps.`;
        approvalMessage = { ...message, text: approvalText };
      }

      const existingThreadFromTx = (Array.isArray(currentInquiry?.reviewThread)
        ? currentInquiry.reviewThread.filter(isValidReviewMessage)
        : []) as unknown as ReviewMessage[];
      const threadWithOriginalMessage = currentInquiry
        ? ensureThreadMessage(existingThreadFromTx, {
            id: `inquiry-${id}`,
            role: "applicant" as const,
            createdAt: currentInquiry.createdAt.toISOString(),
            text: currentInquiry.message,
          })
        : existingThreadFromTx;

      const updatedThreadFromTx = (
        isStatusOnlyAction ? threadWithOriginalMessage : [approvalMessage, ...threadWithOriginalMessage]
      ) as unknown as Prisma.InputJsonArray;

      const updated = await tx.inquiry.update({
        where: { id },
        data: {
          ...updateData,
          reviewThread: updatedThreadFromTx,
          ...(action === "approve" && approvalStatus
            ? {
                reviewStatus: approvalStatus === "WAITLISTED" ? "Waitlisted" : "Approved",
                response: approvalMessage.text,
                respondedAt: new Date(),
                isResolved: true,
                lastUpdatedBy: "admin",
              }
            : {}),
        },
      });

      if (action === "prequalify" && currentInquiry?.application?.id) {
        if (!physicalVerificationDeadline) {
          throw new Error("Missing physical verification deadline.");
        }
        await tx.skeapApplication.update({
          where: { id: currentInquiry.application.id },
          data: {
            status: SubmissionStatus.PRE_QUALIFIED,
            physicalDocumentsConfirmed: false,
            physicalVerificationDeadline,
          },
        });
        if (currentInquiry.userId) {
          await tx.notification.create({
            data: {
              userId: currentInquiry.userId,
              sourceKey: `skeap-physical-ctc:${message.id}`,
              message: `${PHYSICAL_CROSS_MATCHING_TITLE}\n\n${message.text}`,
            },
          });
        }
      }

      if (action === "return" && currentInquiry?.application?.id) {
        const uploadedFiles = normalizeUploadedFiles(currentInquiry.application.uploadedFiles);
        await tx.skeapApplication.update({
          where: { id: currentInquiry.application.id },
          data: {
            status: "RETURNED_FOR_EDIT",
            physicalDocumentsConfirmed: false,
            ...(uploadedFiles
              ? {
                  uploadedFiles: Object.fromEntries(
                    Object.entries(uploadedFiles).map(([key, upload]) => [
                      key,
                      {
                        url: upload.url,
                        ...(upload.name !== undefined ? { name: upload.name } : {}),
                        ...(upload.verified !== undefined ? { verified: upload.verified } : {}),
                        ...(upload.ocrNameStatus !== undefined ? { ocrNameStatus: upload.ocrNameStatus } : {}),
                      },
                    ])
                  ),
                }
              : {}),
          },
        });
        await writeAuditLog(tx, {
          action: "APPLICATION_RETURNED_FOR_EDITS",
          actorId: appUser.id,
          targetTable: "inquiries",
          targetId: id,
          beforeData: {
            reviewStatus: currentInquiry.reviewStatus,
            applicationStatus: currentInquiry.application.status,
          },
          afterData: {
            reviewStatus: "Returned",
            applicationStatus: "RETURNED_FOR_EDIT",
            corrections: text,
          },
          metadata: {
            target: currentInquiry.application.applicantName || currentInquiry.userId,
            targetId: id,
            reason: text,
          },
        });
      }

      if (action === "approve" && currentInquiry?.application?.userId) {
        const applicantId = currentInquiry.application.userId;
        if (currentInquiry.application?.id) {
          await tx.skeapApplication.update({
            where: { id: currentInquiry.application.id },
            data: {
              status: approvalStatus,
              waitlistPosition: approvalStatus === "WAITLISTED" ? waitlistPosition : null,
              physicalDocumentsConfirmed,
            },
          });
        }

        if (approvalStatus === "APPROVED") {
          const promotionTime = new Date();
          const schedules = await tx.academicTermSchedule.findMany({
            select: { id: true, semester: true, opensAt: true, closesAt: true },
          });
          const entryTerm = resolveGranteeEntryTerm(schedules, promotionTime);
          const school = normalizeSkeapSchoolName(
            currentInquiry.application?.school ||
              currentInquiry.application?.currentCourse ||
              GRANTEE_PLACEHOLDER_SCHOOL
          );
          const yearLevel = currentInquiry.application?.yearLevel || GRANTEE_PLACEHOLDER_YEAR_LEVEL;

          await tx.user.update({
            where: { id: applicantId },
            data: { role: Role.GRANTEE },
          });
          const grantee = await tx.grantee.upsert({
            where: { userId: applicantId },
            create: {
              userId: applicantId,
              school,
              yearLevel,
              status: "ACTIVE",
              dateEnrolled: promotionTime,
              entryAcademicYear: entryTerm.schoolYear,
              entrySemester: entryTerm.semester,
              journeyStart: null,
              journeyEnd: null,
            },
            update: {
              school,
              yearLevel,
              status: "ACTIVE",
              dateRemoved: null,
              ...(currentInquiry.application.user.grantee?.status === "REMOVED" ||
              currentInquiry.application.user.grantee?.status === "REVOKED" ||
              !currentInquiry.application.user.grantee?.entryAcademicYear ||
              !currentInquiry.application.user.grantee.entrySemester
                ? {
                    dateEnrolled: promotionTime,
                    entryAcademicYear: entryTerm.schoolYear,
                    entrySemester: entryTerm.semester,
                  }
                : {}),
            },
            select: { id: true, entryAcademicYear: true, entrySemester: true },
          });
          const persistedAcademicYear = grantee.entryAcademicYear ?? entryTerm.schoolYear;
          const persistedSemester = grantee.entrySemester ?? entryTerm.semester;
          approvalTerm = {
            academicYear: persistedAcademicYear,
            semester: persistedSemester,
          };
          const persistedEntryTerm = `${persistedAcademicYear} ${persistedSemester}`;
          const existingPayout = await tx.accountingPayout.findUnique({
            where: { granteeId: grantee.id },
            select: { status: true, disbursedAt: true },
          });
          const shouldRefreshUnfiledPayout =
            !existingPayout?.disbursedAt &&
            (existingPayout?.status === AccountingPayoutStatus.PENDING ||
              existingPayout?.status === AccountingPayoutStatus.NOT_YET_FILED);
          const grantAmount = getSkeapGrantAmount();
          await tx.accountingPayout.upsert({
            where: { granteeId: grantee.id },
            create: {
              granteeId: grantee.id,
              amount: grantAmount,
              semester: persistedEntryTerm,
              status: AccountingPayoutStatus.NOT_YET_FILED,
            },
            update: shouldRefreshUnfiledPayout
              ? {
                  amount: grantAmount,
                  semester: persistedEntryTerm,
                  status: AccountingPayoutStatus.NOT_YET_FILED,
                }
              : {},
          });
        }
      }

      return { updatedInquiry: updated, approvalTerm };
    }, {
      isolationLevel: action === "approve"
        ? Prisma.TransactionIsolationLevel.ReadCommitted
        : Prisma.TransactionIsolationLevel.Serializable,
      timeout: action === "approve" ? 30_000 : 5_000,
    });

    if (action === "prequalify" && inquiry.userId) {
      try {
        const applicantEmail =
          inquiry.application?.emailAddress?.trim() || inquiry.user.email?.trim();
        if (!applicantEmail) {
          throw new Error("The SKEAP applicant does not have an email address.");
        }

        const applicationTerm = getCurrentAcademicSemester(
          inquiry.application?.submittedAt ?? inquiry.createdAt,
        );
        const emailBody =
          `${message.text}\n\nApplication term: ${applicationTerm}`;
        const htmlBody = `
          <p>${escapeHtml(message.text)}</p>
          <p><strong>Application term:</strong> ${escapeHtml(applicationTerm)}</p>`;

        const transporter = createGmailTransporter();
        await sendTransactionalEmail(
          transporter,
          applicantEmail,
          PHYSICAL_CROSS_MATCHING_TITLE,
          emailBody,
          `skeap-physical-ctc-${id}-${message.id}`,
          htmlBody,
        );
      } catch (error) {
        console.error(
          "SKEAP application moved to FOR_PHYSICAL_CTC, but the applicant email could not be sent:",
          error,
        );
      }
    }

    if (
      action === "approve" &&
      updatedInquiry.reviewStatus === "Approved" &&
      inquiry.userId &&
      inquiry.application?.id &&
      approvalTerm
    ) {
      try {
        await createSkeapGranteeApprovalNotification({
          applicationId: inquiry.application.id,
          userId: inquiry.userId,
          academicYear: approvalTerm.academicYear,
          semester: approvalTerm.semester,
        });
      } catch (error) {
        console.error("SKEAP approval completed, but the approval notification could not be created:", error);
      }

      try {
        const applicantEmail =
          inquiry.application.emailAddress?.trim() || inquiry.user.email?.trim();
        if (!applicantEmail) {
          throw new Error("The SKEAP applicant does not have an email address.");
        }
        await sendGranteeApprovalEmail({
          to: applicantEmail,
          applicantName: inquiry.application.applicantName?.trim() || "Scholar",
          academicYear: approvalTerm.academicYear,
          semester: approvalTerm.semester,
          dashboardUrl: getSkeapDashboardUrl(),
        });
      } catch (error) {
        console.error("SKEAP approval completed, but the approval email could not be sent:", error);
      }

      try {
        const notificationResult = await notifyGranteesToUploadRequirements({
          targetUserIds: [inquiry.userId],
          trigger: "GRANTEE_APPROVED",
        });
        if (notificationResult.errors.length > 0) {
          console.error("SKEAP approval completed with requirement notification errors:", notificationResult.errors);
        }
      } catch (error) {
        console.error("SKEAP approval completed, but requirement notifications failed:", error);
      }
    }

    if (action === "resolve") {
      logAuditEvent({
        actorId: appUser.id,
        actorEmail: appUser.email,
        action: "INQUIRY_RESOLVED",
        resource: "inquiries",
        resourceId: id,
        metadata: { resultingStatus: "RESOLVED", applicantId: inquiry.userId },
      });
    } else if (action === "reopen") {
      logAuditEvent({
        actorId: appUser.id,
        actorEmail: appUser.email,
        action: "INQUIRY_REOPENED",
        resource: "inquiries",
        resourceId: id,
        metadata: { resultingStatus: "OPEN", applicantId: inquiry.userId },
      });
    } else if (action === "approve") {
      logAuditEvent({
        actorId: appUser.id,
        actorEmail: appUser.email,
        action: "APPLICATION_APPROVED",
        resource: "inquiries",
        resourceId: id,
        metadata: {
          applicantId: inquiry.userId,
          target: inquiry.application?.applicantName || inquiry.userId,
          resultingStatus: updatedInquiry.reviewStatus ?? "Approved",
          physicalDocumentsConfirmed: true,
          physicalVerificationAt: message.createdAt,
        },
      });
    } else if (action === "prequalify") {
      logAuditEvent({
        actorId: appUser.id,
        actorEmail: appUser.email,
        action: "APPLICATION_PRE_QUALIFIED",
        resource: "inquiries",
        resourceId: id,
        metadata: {
          applicantId: inquiry.userId,
          target: inquiry.application?.applicantName || inquiry.userId,
          resultingStatus: "PRE_QUALIFIED",
        },
      });
    }

    if (action === "approve" && approvalTerm) {
      try {
        await refreshActiveGranteesMV();
      } catch (error) {
        console.error("SKEAP application was approved, but the active grantee view could not be refreshed:", error);
        return NextResponse.json(
          { error: "SKEAP application was approved, but the active grantee list could not be refreshed." },
          { status: 503 },
        );
      }
    }

    await refreshSkeapApplicationsAdminView();
    revalidatePath("/admin/skeap-applications");
    revalidatePath("/admin");
    revalidatePath("/admin/inquiries");
    revalidatePath(`/applications/${id}`);
    if (action === "approve") {
      revalidatePath("/applications");
      revalidatePath("/youth-dashboard");
      if (updatedInquiry.reviewStatus === "Approved") {
        revalidatePath("/grantee-dashboard");
        revalidatePath("/admin/members");
        revalidatePath("/admin/kk-profiling");
      }
    }
    if (action === "prequalify") {
      revalidatePath("/applications");
      revalidatePath("/youth-dashboard");
    }

    return NextResponse.json({
      success: true,
      reviewThread: updatedInquiry.reviewThread,
      reviewStatus: updatedInquiry.reviewStatus ?? undefined,
      response: updatedInquiry.response ?? null,
      respondedAt: updatedInquiry.respondedAt?.toISOString() ?? null,
      isResolved: updatedInquiry.isResolved,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update inquiry";
    console.error("Inquiry update failed:", error);
    if (message === "GRANTEE_ARCHIVED") {
      return NextResponse.json({ error: "Graduated Grantee records cannot be changed by application approval." }, { status: 409 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json(
        { error: "Application capacity changed while approving. Refresh and try again to see the current outcome." },
        { status: 409 }
      );
    }
    if (message === "This application is no longer eligible to be returned for edits.") {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    if (
      message === "This application is no longer eligible for pre-qualification." ||
      message === "All required online documents must be pre-screened before pre-qualification." ||
      message === "Only pre-qualified applications can be approved."
    ) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    if (
      message === "Waitlisted applications must be promoted from the waitlist before approval." ||
      message === "The linked SKEAP application could not be found."
    ) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
