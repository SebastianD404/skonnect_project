import "server-only";
import { prisma } from "@/lib/prisma";

export const YOUTH_PORTAL_HERO_SETTING_KEY = "youth_portal_hero";
export const DEFAULT_YOUTH_PORTAL_HERO_IMAGE = "/brgyhall.jpeg";

export async function getYouthPortalHeroImageUrl() {
  const setting = await prisma.adminSettings.findUnique({
    where: { key: YOUTH_PORTAL_HERO_SETTING_KEY },
    select: { youthHeroImageUrl: true },
  });
  const imageUrl = setting?.youthHeroImageUrl?.trim();
  return imageUrl || null;
}
