import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import GranteeDocumentsPageClient from "./GranteeDocumentsPageClient";
import { isGranteeProfileComplete } from "@/lib/grantee-profile";
import { getAcademicTermScheduleState } from "@/lib/academic-term-schedule";
import { detectGranteeTargetTerm } from "@/lib/grantee-semester";
import type { DetectedGranteeTargetTerm } from "@/lib/grantee-semester";
import type { SubmissionStatus } from "@prisma/client";
import GranteeDataRefresh from "../GranteeDataRefresh";
import { syncComplianceDeadlines } from "@/lib/compliance-deadlines";

export const dynamic = "force-dynamic";

export default async function GranteeDocumentsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const appUser = await prisma.user.findFirst({
    where: {
      authId: user.id,
      isActive: true,
    },
    include: {
      grantee: true,
    },
  });

  if (!appUser || appUser.role !== "GRANTEE") {
    redirect("/login");
  }

  let complianceDeadlineAt: string | null = null;
  if (appUser.grantee?.id) {
    try {
      await syncComplianceDeadlines({ granteeId: appUser.grantee.id });
    } catch (error) {
      console.error("Could not sync SKEAP requirement deadlines for the submission page:", error);
    }
    const granteeDeadline = await prisma.grantee.findUnique({
      where: { id: appUser.grantee.id },
      select: { complianceDeadlineAt: true },
    });
    complianceDeadlineAt = granteeDeadline?.complianceDeadlineAt?.toISOString() ?? null;
  }

  let submissions: Array<{
    id: string;
    semester: string;
    status: SubmissionStatus;
    coeStatus: SubmissionStatus;
    gradesStatus: SubmissionStatus;
    ocrStatus: "OCR_PENDING" | "OCR_DONE" | "OCR_NEEDS_REVIEW" | "OCR_FAILED" | null;
    reviewNotes: string | null;
    coeReviewNotes: string | null;
    gradesReviewNotes: string | null;
    flaggedFields: string[];
    resubmittedFields: string[];
    submittedAt: Date;
    reviewedAt: Date | null;
    gradeFileUrl: string;
    coeFileUrl: string;
  }> = [];

  if (appUser.grantee?.id) {
    try {
      const raw = await prisma.submission.findMany({
        where: { granteeId: appUser.grantee.id },
        orderBy: { submittedAt: "desc" },
        select: {
          id: true,
          semester: true,
          status: true,
          coeStatus: true,
          gradesStatus: true,
          ocrStatus: true,
          reviewNotes: true,
          coeReviewNotes: true,
          gradesReviewNotes: true,
          flaggedFields: true,
          resubmittedFields: true,
          submittedAt: true,
          reviewedAt: true,
          gradeFileUrl: true,
          coeFileUrl: true,
        },
      });

      submissions = raw;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/flaggedFields|resubmittedFields|ocrStatus|does not exist/i.test(message)) {
        throw error;
      }

      const fallback = await prisma.submission.findMany({
        where: { granteeId: appUser.grantee.id },
        orderBy: { submittedAt: "desc" },
        select: {
          id: true,
          semester: true,
          status: true,
          coeStatus: true,
          gradesStatus: true,
          reviewNotes: true,
          coeReviewNotes: true,
          gradesReviewNotes: true,
          submittedAt: true,
          reviewedAt: true,
          gradeFileUrl: true,
          coeFileUrl: true,
        },
      });

      submissions = fallback.map((item) => ({
        ...item,
        ocrStatus: null,
        flaggedFields: [],
        resubmittedFields: [],
      }));
    }
  }

  
  const serialized = submissions.map((submission) => ({
    id: submission.id,
    semester: submission.semester,
    status: submission.status,
    coeStatus: submission.coeStatus,
    gradesStatus: submission.gradesStatus,
    ocrStatus: submission.ocrStatus,
    reviewNotes: submission.reviewNotes,
    coeReviewNotes: submission.coeReviewNotes,
    gradesReviewNotes: submission.gradesReviewNotes,
    flaggedFields: submission.flaggedFields,
    resubmittedFields: submission.resubmittedFields,
    submittedAt: submission.submittedAt.toISOString(),
    reviewedAt: submission.reviewedAt ? submission.reviewedAt.toISOString() : null,
    gradeFileUrl: submission.gradeFileUrl,
    coeFileUrl: submission.coeFileUrl,
  }));

  const canSubmit = isGranteeProfileComplete(appUser.grantee);
  const now = new Date();
  const { schedules, window: academicTermWindow } = await getAcademicTermScheduleState(now);
  const detectedTerm: DetectedGranteeTargetTerm | null = appUser.grantee?.id
    ? await detectGranteeTargetTerm(appUser.id, { schedules, now })
    : null;
  const serializedAcademicTermSchedules = schedules.map((schedule) => ({
    semester: schedule.semester,
    opensAt: schedule.opensAt.toISOString(),
    closesAt: schedule.closesAt.toISOString(),
  }));

  return (
    <>
      <GranteeDataRefresh />
      <main className="px-4 pb-20 pt-12 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <GranteeDocumentsPageClient
            resetKey={`${academicTermWindow.status}:${academicTermWindow.semester ?? "none"}:${detectedTerm?.termLabel ?? "none"}:${detectedTerm?.hasPendingSubmission ?? false}:${detectedTerm?.canReplacePendingSubmission ?? false}:${serializedAcademicTermSchedules.map((schedule) => `${schedule.semester}:${schedule.opensAt}:${schedule.closesAt}`).join("|")}`}
            submissions={serialized}
            canSubmit={canSubmit}
            complianceDeadlineAt={complianceDeadlineAt}
            academicTermWindow={academicTermWindow}
            academicTermSchedules={serializedAcademicTermSchedules}
            detectedTerm={detectedTerm}
          />
        </div>
      </main>
    </>
  );
}
