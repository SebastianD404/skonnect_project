import { Suspense } from "react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import { getRoleHomePath } from "@/lib/auth";
import { getPastGranteeReapplicationState } from "@/lib/past-grantee-reapplication";
import {
  isSkeapApplicationBlockingReapplication,
} from "@/lib/skeap-application-guard";
import { getAcademicYearDateRange, getCurrentAcademicYear } from "@/lib/semester";
import HomePageContent from "./HomePageContent";
import HomeSkeleton from "./HomeSkeleton";
import { getYouthPortalHeroImageUrl } from "@/lib/youth-portal-settings";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const appUser = user
    ? await prisma.user.findFirst({
      where: { authId: user.id, isActive: true },
      select: { id: true, role: true },
    })
    : null;
  const currentCycle = getAcademicYearDateRange(getCurrentAcademicYear());
  const [initialHeroState, initialHeroImageUrl, initialUserKkData, initialSkeapApplication] = await Promise.all([
    getPastGranteeReapplicationState(appUser?.id ?? null),
    getYouthPortalHeroImageUrl(),
    appUser
      ? prisma.user.findUnique({
          where: { id: appUser.id },
          select: {
            kkProfile: { select: { isVerified: true } },
            profilingRegistrations: {
              where: { program: "KK" },
              orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
              take: 1,
              select: { reviewStatus: true, submittedAt: true, reviewNotes: true },
            },
          },
        })
      : Promise.resolve(null),
    appUser && currentCycle
      ? prisma.skeapApplication.findFirst({
          where: {
            userId: appUser.id,
            submittedAt: { gte: currentCycle.start, lt: currentCycle.end },
          },
          orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
          select: { status: true },
        })
      : Promise.resolve(null),
  ]);
  const destination = getRoleHomePath(appUser?.role);

  if (destination && !initialHeroState.isPastGrantee) {
    redirect(destination);
  }

  return (
    <Suspense fallback={<HomeSkeleton />}>
      <HomePageContent
        initialHeroState={initialHeroState}
        initialHeroImageUrl={initialHeroImageUrl}
        initialKkProfilingApplicationState={{
          userId: appUser?.id ?? null,
          hasApplication: Boolean(initialUserKkData?.profilingRegistrations[0]),
          reviewStatus:
            initialUserKkData?.profilingRegistrations[0]?.reviewStatus ??
            (initialUserKkData?.kkProfile?.isVerified ? "APPROVED" : null),
          submittedAt:
            initialUserKkData?.profilingRegistrations[0]?.submittedAt.toISOString() ?? null,
          reviewNotes:
            initialUserKkData?.profilingRegistrations[0]?.reviewNotes ?? null,
          isProfileVerified: initialUserKkData?.kkProfile?.isVerified === true,
        }}
        initialSkeapApplicationState={{
          userId: appUser?.id ?? null,
          hasCurrentApplication: isSkeapApplicationBlockingReapplication(
            initialSkeapApplication?.status,
          ),
        }}
      />
    </Suspense>
  );
}
