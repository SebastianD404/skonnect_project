import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import { ensureProfile } from "@/lib/auth";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import ApplicationReviewClient from "./ApplicationReviewClient";
import { getApplicantUploadedFiles } from "@/lib/skeap-upload";
import { getSkeapWaitlistCycleState } from "@/lib/skeap-waitlist-cycle";
import { getCurrentAcademicYear } from "@/lib/semester";

type Props = { params: Promise<{ id?: string }> };

type ReviewMessage = {
  id: string;
  role: "admin" | "applicant";
  createdAt: string;
  text: string;
  action?: "return";
  eventType?: "RESUBMISSION";
  attachments?: {
    fileId: string;
    documentLabel?: string;
    fileName: string;
    fileUrl: string;
    fileType: string;
    adminRemark: string;
  }[];
};

export default async function ApplicationPage({ params }: Props) {
  const { id } = await params;
  if (!id) {
    notFound();
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let currentUserId: string | null = null;
  let appUserProfile: Awaited<ReturnType<typeof ensureProfile>> = null;
  if (user) {
    const appUser = await ensureProfile(user);
    if (appUser) {
      appUserProfile = appUser;
      currentUserId = appUser.id;
    }
  }

  const application = await prisma.inquiry.findUnique({
    where: { id },
    select: {
      id: true,
      userId: true,
      user: {
        select: {
          kkProfile: {
            select: {
              purok: true,
            },
          },
        },
      },
      message: true,
      response: true,
      isResolved: true,
      createdAt: true,
      reviewThread: true,
      reviewStatus: true,
      resubmittedAt: true,
      lastUpdatedBy: true,
      application: {
        select: {
          id: true,
          status: true,
          submittedAt: true,
          waitlistOfferStatus: true,
          waitlistOfferExpiresAt: true,
          physicalVerificationDeadline: true,
          waitlistRemark: true,
          school: true,
          educationLevel: true,
          currentCourse: true,
          yearLevel: true,
          gwa: true,
          applicantName: true,
          permanentAddress: true,
          dateOfBirth: true,
          placeOfBirth: true,
          age: true,
          civilStatus: true,
          gender: true,
          fathersName: true,
          fathersOccupation: true,
          fathersContact: true,
          mothersMaidenName: true,
          mothersOccupation: true,
          mothersContact: true,
          contactNumber: true,
          emailAddress: true,
          photoFileUrl: true,
          uploadedFiles: true,
        },
      },
    },
  });

  if (!application) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <h1 className="text-2xl font-semibold text-slate-900">Application not found</h1>
        <p className="mt-3 text-sm text-slate-600">We could not find this application record.</p>
        <Link href="/programs" className="mt-5 inline-flex rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50">
          Back to programs
        </Link>
      </div>
    );
  }

  if (!user) {
    redirect(`/login?next=/applications/${id}`);
  }

  if (!appUserProfile) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <h1 className="text-2xl font-semibold text-slate-900">Session issue</h1>
        <p className="mt-3 text-sm text-slate-600">We could not verify your account. Please sign in again.</p>
        <Link href="/login" className="mt-5 inline-flex rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50">
          Sign in again
        </Link>
      </div>
    );
  }

  // Allow users to view their application even if they haven't completed
  // the first-login security check. The secure-account enforcement is
  // handled by middleware for protected areas and during the login flow.

  if (!currentUserId || application.userId !== currentUserId) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <h1 className="text-2xl font-semibold text-slate-900">Not authorized</h1>
        <p className="mt-3 text-sm text-slate-600">You do not have permission to view this application.</p>
        <Link href="/programs" className="mt-5 inline-flex rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50">
          Back to programs
        </Link>
      </div>
    );
  }

  if (application.reviewStatus?.toUpperCase() === "APPROVED") {
    redirect(
      appUserProfile.role === "YOUTH"
        ? `/applications/${id}/history`
        : "/grantee-dashboard"
    );
  }

  const reviewThread = Array.isArray(application.reviewThread)
    ? (application.reviewThread as ReviewMessage[]).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
    : [];

  let waitlistStatus: {
    isWaitlisted: boolean;
    isCycleClosedAndFull: boolean;
    offerStatus: "OFFERED" | null;
    offerExpiresAt: string | null;
  } = {
    isWaitlisted: false,
    isCycleClosedAndFull: false,
    offerStatus: null,
    offerExpiresAt: null,
  };
  if (application.application?.status === "WAITLISTED") {
    const cycle = getCurrentAcademicYear(application.application.submittedAt);
    const cycleState = await getSkeapWaitlistCycleState(cycle);
    const isOfferActive = application.application.waitlistOfferStatus === "OFFERED";
    waitlistStatus = {
      isWaitlisted: true,
      isCycleClosedAndFull: cycleState.isClosed,
      offerStatus: isOfferActive ? "OFFERED" : null,
      offerExpiresAt: isOfferActive
        ? application.application.waitlistOfferExpiresAt?.toISOString() ?? null
        : null,
    };
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <ApplicationReviewClient
          application={{
            id: application.id,
            message: application.message,
            response: application.response,
            isResolved: application.isResolved,
            createdAt: application.createdAt.toISOString(),
            reviewThread,
            reviewStatus: application.reviewStatus ?? "Pending review",
            resubmittedAt: application.resubmittedAt?.toISOString() ?? null,
            lastUpdatedBy: application.lastUpdatedBy,
            waitlistStatus,
            application: application.application
              ? {
                  id: application.application.id,
                  status: application.application.status,
                  physicalVerificationDeadline: application.application.physicalVerificationDeadline?.toISOString() ?? null,
                  waitlistRemark: application.application.waitlistRemark,
                  school: application.application.school ?? undefined,
                  educationLevel: application.application.educationLevel ?? undefined,
                  currentCourse: application.application.currentCourse,
                  yearLevel: application.application.yearLevel,
                  gwa: application.application.gwa ?? undefined,
                  applicantName: application.application.applicantName ?? undefined,
                  permanentAddress: application.application.permanentAddress ?? undefined,
                  purok: application.user.kkProfile?.purok ?? undefined,
                  dateOfBirth: application.application.dateOfBirth ? application.application.dateOfBirth.toISOString() : undefined,
                  placeOfBirth: application.application.placeOfBirth ?? undefined,
                  age: application.application.age ?? undefined,
                  civilStatus: application.application.civilStatus ?? undefined,
                  gender: application.application.gender ?? undefined,
                  fathersName: application.application.fathersName ?? undefined,
                  fathersOccupation: application.application.fathersOccupation ?? undefined,
                  fathersContact: application.application.fathersContact ?? undefined,
                  mothersMaidenName: application.application.mothersMaidenName ?? undefined,
                  mothersOccupation: application.application.mothersOccupation ?? undefined,
                  mothersContact: application.application.mothersContact ?? undefined,
                  contactNumber: application.application.contactNumber ?? undefined,
                  emailAddress: application.application.emailAddress ?? undefined,
                  photoFileUrl: application.application.photoFileUrl ?? undefined,
                  uploadedFiles: getApplicantUploadedFiles(application.application.uploadedFiles),
                }
              : undefined,
          }}
        />
      </div>
    </div>
  );
}
