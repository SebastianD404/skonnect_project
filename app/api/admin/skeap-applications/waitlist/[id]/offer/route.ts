import { Role, SubmissionStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { ensureProfile } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit/logger";
import { getAcademicYearDateRange } from "@/lib/semester";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import { getSkeapCapacitySnapshot, lockSkeapCapacity } from "@/lib/skeap-capacity";
import { refreshSkeapApplicationsAdminView } from "@/lib/application-admin-view-refresh";
import {
  getSkeapWaitlistCycle,
  getSkeapWaitlistCycleState,
} from "@/lib/skeap-waitlist-cycle";
import { reindexSkeapWaitlist } from "@/lib/skeap-waitlist";
import {
  buildPhysicalVerificationNoticeBody,
  PHYSICAL_CROSS_MATCHING_TITLE,
  UPDATED_PHYSICAL_CROSS_MATCHING_TITLE,
} from "@/lib/skeap-physical-verification";
import {
  getSkeapWaitlistOfferDays,
  getWaitlistOfferExpiresAt,
  sendWaitlistSlotOfferEmail,
} from "@/lib/skeap-waitlist-offers";

export const maxDuration = 60;

async function authorizeAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };

  const appUser = await ensureProfile(user);
  if (!appUser || (appUser.role !== Role.SK_OFFICIAL && appUser.role !== Role.SUPER_ADMIN)) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  return { user: appUser };
}

function isIsoTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    !Number.isNaN(Date.parse(value))
  );
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await authorizeAdmin();
  if ("error" in auth) return auth.error;

  const { id } = await params;
  if (!id) return NextResponse.json({ error: "Application id is required." }, { status: 400 });

  try {
    const application = await prisma.$transaction(async (tx) => {
      await lockSkeapCapacity(tx);
      const current = await tx.skeapApplication.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          applicantName: true,
          userId: true,
          waitlistPosition: true,
          waitlistOfferStatus: true,
          waitlistOfferExpiresAt: true,
        },
      });
      if (!current) throw new Error("NOT_FOUND");
      if (current.status !== SubmissionStatus.WAITLISTED) throw new Error("NOT_WAITLISTED");
      if (
        (current.waitlistOfferStatus !== "OFFERED" &&
          current.waitlistOfferStatus !== "EXPIRED") ||
        !current.waitlistOfferExpiresAt
      ) {
        throw new Error("SLOT_OFFER_NOT_ACTIVE");
      }

      const sourceKey = `skeap-waitlist-offer:${current.id}:${current.waitlistOfferExpiresAt.toISOString()}`;
      await tx.skeapApplication.update({
        where: { id: current.id },
        data: {
          waitlistOfferStatus: "NONE",
          waitlistOfferedAt: null,
          waitlistOfferExpiresAt: null,
          physicalVerificationDeadline: null,
          waitlistOfferReminderSentAt: null,
        },
      });
      await tx.notification.updateMany({
        where: { userId: current.userId, sourceKey },
        data: {
          message: "Your SKEAP slot offer was canceled by an administrator. You remain in the waitlist queue.",
          isRead: false,
          readAt: null,
        },
      });

      await writeAuditLog(tx, {
        action: "SKEAP_WAITLIST_SLOT_OFFER_CANCELED",
        actorId: auth.user.id,
        targetTable: "skeap_applications",
        targetId: current.id,
        beforeData: {
          waitlistOfferStatus: current.waitlistOfferStatus,
          waitlistOfferExpiresAt: current.waitlistOfferExpiresAt,
          waitlistPosition: current.waitlistPosition,
        },
        afterData: {
          waitlistOfferStatus: "NONE",
          waitlistOfferedAt: null,
          waitlistOfferExpiresAt: null,
          waitlistPosition: current.waitlistPosition,
        },
        metadata: { applicantName: current.applicantName || "Applicant" },
      });

      return {
        id: current.id,
        applicantName: current.applicantName || "Applicant",
        waitlistPosition: current.waitlistPosition,
      };
    });

    let viewRefreshError: string | null = null;
    try {
      await refreshSkeapApplicationsAdminView();
    } catch (error) {
      viewRefreshError = "Offer was canceled, but the admin waitlist view could not be refreshed.";
      console.error(viewRefreshError, error);
    }

    return NextResponse.json({
      success: true,
      application,
      ...(viewRefreshError ? { viewRefreshError } : {}),
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "UNKNOWN";
    if (code === "NOT_FOUND") return NextResponse.json({ error: "Application not found." }, { status: 404 });
    if (code === "NOT_WAITLISTED") return NextResponse.json({ error: "Application is not currently waitlisted." }, { status: 409 });
    if (code === "SLOT_OFFER_NOT_ACTIVE") return NextResponse.json({ error: "This application does not have an active or overdue slot offer." }, { status: 409 });
    console.error("Failed to cancel SKEAP waitlist slot offer:", error);
    return NextResponse.json({ error: "Unable to cancel the slot offer." }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await authorizeAdmin();
  if ("error" in auth) return auth.error;

  const { id } = await params;
  if (!id) return NextResponse.json({ error: "Application id is required." }, { status: 400 });

  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "A valid offer request is required." }, { status: 400 });
  }
  const payload = body as Record<string, unknown>;
  const requestedDeadline = payload.deadline;
  if (requestedDeadline !== undefined && !isIsoTimestamp(requestedDeadline)) {
    return NextResponse.json({ error: "Compliance deadline must be an ISO timestamp." }, { status: 400 });
  }
  if (
    payload.additionalMessage !== undefined &&
    (typeof payload.additionalMessage !== "string" || payload.additionalMessage.length > 5000)
  ) {
    return NextResponse.json({ error: "Additional message must be 5,000 characters or fewer." }, { status: 400 });
  }
  const now = new Date();
  const additionalMessage = typeof payload.additionalMessage === "string"
    ? payload.additionalMessage.trim()
    : "";

  try {
    const deadline = typeof requestedDeadline === "string"
      ? new Date(requestedDeadline)
      : getWaitlistOfferExpiresAt(now, await getSkeapWaitlistOfferDays());
    if (deadline.getTime() <= now.getTime()) {
      return NextResponse.json({ error: "Compliance deadline must be in the future." }, { status: 400 });
    }

    let noticeTitle = PHYSICAL_CROSS_MATCHING_TITLE;
    let message = "";
    const offer = await prisma.$transaction(async (tx) => {
      await lockSkeapCapacity(tx);
      const cycle = getSkeapWaitlistCycle();
      const cycleRange = getAcademicYearDateRange(cycle);
      if (!cycleRange) throw new Error("SKEAP_CYCLE_UNAVAILABLE");
      const cycleState = await getSkeapWaitlistCycleState(cycle, tx);
      if (cycleState.isClosed) throw new Error("CYCLE_CLOSED");

      await reindexSkeapWaitlist(tx, cycle);
      const application = await tx.skeapApplication.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          submittedAt: true,
          applicantName: true,
          emailAddress: true,
          userId: true,
          waitlistOfferStatus: true,
          waitlistOfferedAt: true,
          waitlistOfferExpiresAt: true,
          waitlistPosition: true,
          user: { select: { fullName: true, email: true } },
        },
      });
      if (!application) throw new Error("NOT_FOUND");
      if (application.status !== SubmissionStatus.WAITLISTED) throw new Error("NOT_WAITLISTED");
      if (application.submittedAt < cycleRange.start || application.submittedAt >= cycleRange.end) {
        throw new Error("STALE_CYCLE");
      }

      const hasExistingOffer =
        (application.waitlistOfferStatus === "OFFERED" ||
          application.waitlistOfferStatus === "EXPIRED") &&
        application.waitlistOfferExpiresAt !== null;
      noticeTitle = hasExistingOffer
        ? UPDATED_PHYSICAL_CROSS_MATCHING_TITLE
        : PHYSICAL_CROSS_MATCHING_TITLE;
      message = [
        noticeTitle,
        "",
        buildPhysicalVerificationNoticeBody(deadline),
        ...(additionalMessage ? ["", additionalMessage] : []),
      ].join("\n");
      const currentOfferNotifications = hasExistingOffer && application.waitlistOfferExpiresAt
        ? await tx.notification.findMany({
            where: {
              userId: application.userId,
              sourceKey: `skeap-waitlist-offer:${application.id}:${application.waitlistOfferExpiresAt.toISOString()}`,
            },
            select: { message: true },
            take: 1,
          })
        : [];
      const hasManualNotice = currentOfferNotifications.some(
        (notification) => typeof notification.message === "string" && notification.message.trim().length > 0,
      );
      if (!hasManualNotice) {
        const [capacity, activeOffers] = await Promise.all([
          getSkeapCapacitySnapshot(tx),
          tx.skeapApplication.findMany({
            where: {
              status: SubmissionStatus.WAITLISTED,
              waitlistOfferStatus: { in: ["OFFERED", "EXPIRED"] },
              waitlistOfferExpiresAt: { not: null },
              submittedAt: { gte: cycleRange.start, lt: cycleRange.end },
            },
            select: { id: true, userId: true, waitlistOfferExpiresAt: true },
          }),
        ]);
        const activeOfferNotifications = activeOffers.length > 0
          ? await tx.notification.findMany({
              where: {
                OR: activeOffers.flatMap((activeOffer) => activeOffer.waitlistOfferExpiresAt
                  ? [{
                      userId: activeOffer.userId,
                      sourceKey: `skeap-waitlist-offer:${activeOffer.id}:${activeOffer.waitlistOfferExpiresAt.toISOString()}`,
                    }]
                  : []),
              },
              select: { userId: true, sourceKey: true, message: true },
            })
          : [];
        const activeManualOfferCount = activeOfferNotifications.filter(
          (notification) => typeof notification.message === "string" && notification.message.trim().length > 0,
        ).length;
        if (cycleState.isClosed || capacity.availableSlots - activeManualOfferCount <= 0) {
          throw new Error("NO_OPEN_SLOTS");
        }
      }

      await tx.skeapApplication.update({
        where: { id: application.id },
        data: {
          waitlistOfferStatus: "OFFERED",
          waitlistOfferedAt: now,
          waitlistOfferExpiresAt: deadline,
          physicalVerificationDeadline: deadline,
          waitlistOfferReminderSentAt: null,
        },
      });

      const sourceKey = `skeap-waitlist-offer:${application.id}:${deadline.toISOString()}`;
      await tx.notification.upsert({
        where: { userId_sourceKey: { userId: application.userId, sourceKey } },
        create: {
          userId: application.userId,
          sourceKey,
          message,
        },
        update: { message, isRead: false, readAt: null },
      });

      await writeAuditLog(tx, {
        action: "SKEAP_WAITLIST_SLOT_OFFERED",
        actorId: auth.user.id,
        targetTable: "skeap_applications",
        targetId: application.id,
        beforeData: {
          waitlistOfferStatus: application.waitlistOfferStatus,
          waitlistOfferExpiresAt: application.waitlistOfferExpiresAt,
        },
        afterData: {
          waitlistOfferStatus: "OFFERED",
          waitlistOfferedAt: now,
          waitlistOfferExpiresAt: deadline,
          physicalVerificationDeadline: deadline,
          message,
        },
        metadata: {
          applicantName: application.applicantName || application.user.fullName,
          queuePosition: application.waitlistPosition,
        },
      });

      return {
        id: application.id,
        applicantName: application.applicantName || application.user.fullName || "Applicant",
        email: application.emailAddress || application.user.email,
        queuePosition: application.waitlistPosition,
        waitlistOfferStatus: "OFFERED" as const,
        waitlistOfferedAt: now.toISOString(),
        waitlistOfferExpiresAt: deadline.toISOString(),
        waitlistOfferMessage: message,
      };
    }, { maxWait: 10_000, timeout: 30_000 });

    let emailSent = false;
    let emailSkipped = false;
    let emailError: string | null = null;
    if (offer.email) {
      try {
        await sendWaitlistSlotOfferEmail({
          applicationId: offer.id,
          email: offer.email,
          title: noticeTitle,
          message,
          sentAt: now,
          deadline,
        });
        emailSent = true;
      } catch (error) {
        emailError = error instanceof Error ? error.message : "Unknown email delivery error";
        console.error("SKEAP waitlist offer was saved, but the email could not be sent:", {
          applicationId: offer.id,
          error: emailError,
        });
      }
    } else {
      emailSkipped = true;
    }

    let viewRefreshError: string | null = null;
    try {
      await refreshSkeapApplicationsAdminView();
    } catch (error) {
      viewRefreshError = "Offer was saved, but the admin waitlist view could not be refreshed.";
      console.error(viewRefreshError, error);
    }

    return NextResponse.json({
      success: true,
      application: offer,
      deadline: deadline.toISOString(),
      emailSent,
      emailRecipient: emailSent ? offer.email : null,
      emailSkipped,
      ...(emailError ? { emailError: "Offer was saved and an in-app notification was recorded, but email delivery failed." } : {}),
      ...(viewRefreshError ? { viewRefreshError } : {}),
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "UNKNOWN";
    if (code === "NOT_FOUND") return NextResponse.json({ error: "Application not found." }, { status: 404 });
    if (code === "NOT_WAITLISTED") return NextResponse.json({ error: "Application is not currently waitlisted." }, { status: 409 });
    if (code === "NO_OPEN_SLOTS") return NextResponse.json({ error: "No open SKEAP slots are available to offer." }, { status: 409 });
    if (code === "CYCLE_CLOSED") return NextResponse.json({ error: "The active SKEAP waitlist cycle is closed." }, { status: 409 });
    if (code === "STALE_CYCLE") return NextResponse.json({ error: "Application is not part of the active SKEAP waitlist cycle." }, { status: 409 });
    console.error("Failed to offer SKEAP waitlist slot:", error);
    return NextResponse.json({ error: "Unable to offer a SKEAP slot." }, { status: 500 });
  }
}
