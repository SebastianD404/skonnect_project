import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { generateSkeapApplicationPdf } from "@/lib/skeap-application-pdf";

const SKEAP_APPLICATION_PDF_BASE_SELECT = {
  id: true,
  userId: true,
  educationLevel: true,
  currentCourse: true,
  yearLevel: true,
  enrollmentFileUrl: true,
  reportCardFileUrl: true,
  status: true,
  submittedAt: true,
  updatedAt: true,
  applicantName: true,
  permanentAddress: true,
  dateOfBirth: true,
  placeOfBirth: true,
  fathersName: true,
  fathersOccupation: true,
  fathersContact: true,
  mothersMaidenName: true,
  mothersOccupation: true,
  mothersContact: true,
  contactNumber: true,
  emailAddress: true,
  uploadedFiles: true,
  photoFileUrl: true,
  age: true,
  civilStatus: true,
  school: true,
  gender: true,
  parentGuardianRegisteredVoter: true,
  parentGuardianVoterFullName: true,
  parentGuardianName: true,
  parentGuardianContact: true,
  numberOfDependents: true,
  educationalBackground: true,
} satisfies Prisma.SkeapApplicationSelect;

async function getSkeapApplicationPdfSelect() {
  const [columns] = await prisma.$queryRaw<
    Array<{ hasRegisteredVoter: boolean; hasFamilyIncome: boolean }>
  >`
    SELECT
      EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'skeap_applications'
          AND column_name = 'registeredVoter'
      ) AS "hasRegisteredVoter",
      EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'skeap_applications'
          AND column_name = 'totalFamilyMonthlyIncome'
      ) AS "hasFamilyIncome"
  `;

  return {
    ...SKEAP_APPLICATION_PDF_BASE_SELECT,
    ...(columns?.hasRegisteredVoter ? { registeredVoter: true } : {}),
    ...(columns?.hasFamilyIncome ? { totalFamilyMonthlyIncome: true } : {}),
  } satisfies Prisma.SkeapApplicationSelect;
}

export async function getSkeapApplicationPdfExport(id: string) {
  const applicationSelect = await getSkeapApplicationPdfSelect();
  let application = await prisma.skeapApplication.findUnique({
    where: { id },
    select: applicationSelect,
  });
  let submittedAt: Date | undefined;

  if (!application) {
    const inquiry = await prisma.inquiry.findUnique({
      where: { id },
      select: {
        createdAt: true,
        application: { select: applicationSelect },
      },
    });
    if (!inquiry?.application) return null;
    application = inquiry.application;
    submittedAt = inquiry.createdAt;
  }

  const applicant = await prisma.user.findUnique({
    where: { id: application.userId },
    select: {
      fullName: true,
      email: true,
      phoneNumber: true,
      avatarUrl: true,
      kkProfile: {
        select: {
          firstName: true,
          middleName: true,
          lastName: true,
          purok: true,
          barangay: true,
          addressLine: true,
        },
      },
      profilingRegistrations: {
        orderBy: { submittedAt: "desc" },
        take: 1,
        select: {
          registeredNationalVoter: true,
          sex: true,
          age: true,
          civilStatus: true,
          contactNumber: true,
        },
      },
    },
  });
  const registration = applicant?.profilingRegistrations[0];

  return generateSkeapApplicationPdf(
    { ...application, submittedAt: submittedAt ?? application.submittedAt },
    {
      fullName: applicant?.fullName,
      firstName: applicant?.kkProfile?.firstName,
      middleName: applicant?.kkProfile?.middleName,
      lastName: applicant?.kkProfile?.lastName,
      email: applicant?.email,
      contactNumber: registration?.contactNumber ?? applicant?.phoneNumber,
      avatarUrl: applicant?.avatarUrl,
      gender: registration?.sex,
      age: registration?.age,
      civilStatus: registration?.civilStatus,
      registeredNationalVoter: registration?.registeredNationalVoter,
      address: applicant?.kkProfile
        ? {
            sitio: applicant.kkProfile.purok,
            barangay: applicant.kkProfile.barangay,
            addressLine: applicant.kkProfile.addressLine,
          }
        : undefined,
    }
  );
}
