import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { Role } from "@prisma/client";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureProfile } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  YOUTH_PORTAL_HERO_SETTING_KEY,
} from "@/lib/youth-portal-settings";

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized", status: 401 as const };

  const profile = await ensureProfile(user);
  if (
    !profile ||
    (profile.role !== Role.SK_OFFICIAL && profile.role !== Role.SUPER_ADMIN)
  ) {
    return { error: "Forbidden", status: 403 as const };
  }

  return { profile };
}

export async function POST(request: NextRequest) {
  const authorization = await requireAdmin();
  if ("error" in authorization) {
    return NextResponse.json(
      { error: authorization.error },
      { status: authorization.status },
    );
  }

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No image file uploaded." }, { status: 400 });
  }

  const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
  if (!allowedTypes.has(file.type)) {
    return NextResponse.json(
      { error: "Only JPG, PNG, and WebP images are allowed." },
      { status: 400 },
    );
  }
  if (file.size > 5 * 1024 * 1024) {
    return NextResponse.json(
      { error: "Image must be 5 MB or smaller." },
      { status: 400 },
    );
  }

  const extension =
    file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
  const storagePath = `portal-assets/hero/youth-home-hero.${extension}`;

  try {
    const supabaseAdmin = createAdminClient();
    const bucketName = "public image";
    const { data: bucket, error: bucketError } =
      await supabaseAdmin.storage.getBucket(bucketName);
    if (bucketError || !bucket) {
      return NextResponse.json(
        { error: `Unable to verify the ${bucketName} Storage bucket is public.` },
        { status: 500 },
      );
    }
    if (!bucket.public) {
      const { error: visibilityError } = await supabaseAdmin.storage.updateBucket(
        bucketName,
        { public: true },
      );
      if (visibilityError) {
        return NextResponse.json(
          { error: `Unable to make the ${bucketName} Storage bucket public: ${visibilityError.message}` },
          { status: 500 },
        );
      }
    }

    const { error: uploadError } = await supabaseAdmin.storage
      .from(bucketName)
      .upload(storagePath, await file.arrayBuffer(), {
        upsert: true,
        contentType: file.type,
        cacheControl: "3600",
      });
    if (uploadError) {
      return NextResponse.json(
        { error: `Failed to upload hero image: ${uploadError.message}` },
        { status: 500 },
      );
    }

    const { data } = supabaseAdmin.storage.from(bucketName).getPublicUrl(storagePath);
    const publicUrl = data.publicUrl;
    if (!publicUrl) {
      return NextResponse.json(
        { error: "Failed to generate the hero image URL." },
        { status: 500 },
      );
    }
    const versionedUrl = new URL(publicUrl);
    versionedUrl.searchParams.set("v", Date.now().toString());
    const heroImageUrl = versionedUrl.toString();

    await prisma.adminSettings.upsert({
      where: { key: YOUTH_PORTAL_HERO_SETTING_KEY },
      create: {
        key: YOUTH_PORTAL_HERO_SETTING_KEY,
        youthHeroImageUrl: heroImageUrl,
      },
      update: { youthHeroImageUrl: heroImageUrl },
    });

    revalidatePath("/", "layout");
    revalidatePath("/youth-dashboard", "page");
    revalidatePath("/admin/settings");
    return NextResponse.json({ heroImageUrl });
  } catch (error) {
    console.error("Youth hero image upload failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to upload hero image." },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  const authorization = await requireAdmin();
  if ("error" in authorization) {
    return NextResponse.json(
      { error: authorization.error },
      { status: authorization.status },
    );
  }

  try {
    await prisma.adminSettings.upsert({
      where: { key: YOUTH_PORTAL_HERO_SETTING_KEY },
      create: {
        key: YOUTH_PORTAL_HERO_SETTING_KEY,
        youthHeroImageUrl: null,
      },
      update: { youthHeroImageUrl: null },
    });

    revalidatePath("/", "layout");
    revalidatePath("/youth-dashboard", "page");
    revalidatePath("/admin/settings");
    return NextResponse.json({ heroImageUrl: null });
  } catch (error) {
    console.error("Youth hero image reset failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to reset hero image." },
      { status: 500 },
    );
  }
}
