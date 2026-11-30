import { Prisma, Sex } from "@prisma/client";
import { getOfficialKkSitio } from "@/lib/address";
import { parseSex } from "@/lib/sex";

export function getKkStatusFromReviewStatus(reviewStatus: string) {
  const normalizedStatus = reviewStatus.trim().toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ");
  if (normalizedStatus === "approved") return "APPROVED";
  if (normalizedStatus === "archived") return "AGED_OUT";
  return "PENDING";
}

export async function syncKkProfileFromLatestRegistration(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<string | null> {
  const [account, registration] = await Promise.all([
    tx.user.findUnique({
      where: { id: userId },
      select: { kkProfileId: true },
    }),
    tx.profilingRegistration.findFirst({
      where: {
        userId,
        reviewStatus: { not: "Superseded", mode: "insensitive" },
      },
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      select: { address: true, reviewStatus: true, sex: true },
    }),
  ]);
  if (!registration) return null;

  if (account?.kkProfileId) {
    const sitio = getOfficialKkSitio(registration.address);
    await tx.kKProfile.update({
      where: { id: account.kkProfileId },
      data: {
        sex: parseSex(registration.sex) ?? Sex.NOT_SPECIFIED,
        isVerified: registration.reviewStatus.trim().toLowerCase() === "approved",
        ...(sitio ? { purok: sitio } : {}),
      },
    });
  }

  return registration.reviewStatus;
}
