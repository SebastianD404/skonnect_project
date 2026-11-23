import { Role } from "@prisma/client";
import { GRANTEE_PLACEHOLDER_SCHOOL, GRANTEE_PLACEHOLDER_YEAR_LEVEL } from "@/lib/grantee-profile";
import { prisma } from "@/lib/prisma";
import { refreshSystemUsersAdminView } from "@/lib/application-admin-view-refresh";
import { getSkeapCapacitySnapshot, lockSkeapCapacity } from "@/lib/skeap-capacity";
import { normalizeSkeapSchoolName } from "@/lib/skeap-school";

export async function reconcileApprovedSkeapGrantee(userId: string, role: Role) {
  if (role !== Role.YOUTH && role !== Role.GRANTEE) return false;

  const [user, application] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, isActive: true },
    }),
    prisma.skeapApplication.findFirst({
      where: { userId, status: "APPROVED" },
      orderBy: { submittedAt: "desc" },
      select: {
        school: true,
        currentCourse: true,
        yearLevel: true,
      },
    }),
  ]);
  if (!user?.isActive || (user.role !== Role.YOUTH && user.role !== Role.GRANTEE)) {
    return false;
  }
  if (!application) return false;

  const existingGrantee = await prisma.grantee.findUnique({
    where: { userId },
    select: { status: true },
  });
  if (
    existingGrantee?.status === "REMOVED" ||
    existingGrantee?.status === "REVOKED" ||
    existingGrantee?.status === "GRADUATED"
  ) {
    return false;
  }
  if (existingGrantee && user.role === Role.GRANTEE) return true;

  const result = await prisma.$transaction(async (tx) => {
    await lockSkeapCapacity(tx);
    const currentUser = await tx.user.findUnique({
      where: { id: userId },
      select: { role: true, isActive: true },
    });
    if (
      !currentUser?.isActive ||
      (currentUser.role !== Role.YOUTH && currentUser.role !== Role.GRANTEE)
    ) {
      return { isApprovedGrantee: false, changed: false };
    }

    const currentApplication = await tx.skeapApplication.findFirst({
      where: { userId, status: "APPROVED" },
      orderBy: { submittedAt: "desc" },
      select: {
        school: true,
        currentCourse: true,
        yearLevel: true,
      },
    });
    if (!currentApplication) return { isApprovedGrantee: false, changed: false };

    const grantee = await tx.grantee.findUnique({
      where: { userId },
      select: { status: true },
    });
    if (
      grantee?.status === "REMOVED" ||
      grantee?.status === "REVOKED" ||
      grantee?.status === "GRADUATED"
    ) {
      return { isApprovedGrantee: false, changed: false };
    }
    if (!grantee) {
      const capacity = await getSkeapCapacitySnapshot(tx, userId);
      if (capacity.isFull) {
        return { isApprovedGrantee: false, changed: false };
      }
    }

    if (currentUser.role === Role.YOUTH) {
      await tx.user.update({
        where: { id: userId },
        data: { role: Role.GRANTEE },
      });
    }

    if (!grantee) {
      await tx.grantee.upsert({
        where: { userId },
        update: {},
        create: {
          userId,
          school: normalizeSkeapSchoolName(
            currentApplication.school || currentApplication.currentCourse || GRANTEE_PLACEHOLDER_SCHOOL
          ),
          yearLevel: currentApplication.yearLevel || GRANTEE_PLACEHOLDER_YEAR_LEVEL,
          status: "ACTIVE",
          dateEnrolled: new Date(),
        },
      });
    }

    return {
      isApprovedGrantee: true,
      changed: currentUser.role === Role.YOUTH || !grantee,
    };
  }, { timeout: 15_000 });

  if (result.changed) await refreshSystemUsersAdminView();
  return result.isApprovedGrantee;
}
