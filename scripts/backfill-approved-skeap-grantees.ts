import "dotenv/config";

import { GranteeStatus, SubmissionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { GRANTEE_PLACEHOLDER_SCHOOL, GRANTEE_PLACEHOLDER_YEAR_LEVEL } from "@/lib/grantee-profile";
import { normalizeSkeapSchoolName } from "@/lib/skeap-school";
import { resolveGranteeEntryTerm } from "@/lib/grantee-semester";
import { refreshKkProfilingApplicationsAdminView } from "@/lib/application-admin-view-refresh";

async function backfillApprovedSkeapGrantees() {
  const approvedApplications = await prisma.skeapApplication.findMany({
    where: { status: SubmissionStatus.APPROVED },
    select: {
      userId: true,
      school: true,
      currentCourse: true,
      yearLevel: true,
      submittedAt: true,
    },
  });

  let createdCount = 0;
  const schedules = await prisma.academicTermSchedule.findMany({
    select: { id: true, semester: true, opensAt: true, closesAt: true },
  });

  for (const application of approvedApplications) {
    const existing = await prisma.grantee.findUnique({
      where: { userId: application.userId },
      select: { id: true },
    });
    if (existing) continue;

    const entryTerm = resolveGranteeEntryTerm(schedules, application.submittedAt);
    await prisma.grantee.create({
      data: {
        userId: application.userId,
        school: normalizeSkeapSchoolName(
          application.school ||
          application.currentCourse ||
          GRANTEE_PLACEHOLDER_SCHOOL,
        ),
        yearLevel: application.yearLevel || GRANTEE_PLACEHOLDER_YEAR_LEVEL,
        status: GranteeStatus.ACTIVE,
        dateEnrolled: application.submittedAt,
        entryAcademicYear: entryTerm.schoolYear,
        entrySemester: entryTerm.semester,
      },
    });
    createdCount += 1;
  }

  if (createdCount > 0) {
    await refreshKkProfilingApplicationsAdminView();
  }

  console.log(
    `Backfill complete: ${createdCount} active Grantee record(s) created for approved SKEAP applications.`,
  );
}

backfillApprovedSkeapGrantees()
  .catch((error: unknown) => {
    console.error("Failed to backfill approved SKEAP grantees:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
