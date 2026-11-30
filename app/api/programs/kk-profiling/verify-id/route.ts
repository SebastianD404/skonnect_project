import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ensureProfile } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { uploadPrivateDocument } from "@/lib/private-documents";
import { MINIMUM_RESIDENCY_MONTHS_TEXT } from "@/lib/residency-requirement";
import {
  getKkStatusFromReviewStatus,
  syncKkProfileFromLatestRegistration,
} from "@/lib/kk-profile-sync";
import { refreshKkProfilingApplicationsAdminView } from "@/lib/application-admin-view-refresh";

const ALLOWED_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/jfif",
  "image/jpg",
  "image/webp",
]);

function isImageType(type: string, fileName: string) {
  const normalizedType = type.toLowerCase();
  return (ALLOWED_TYPES.has(normalizedType) && normalizedType.startsWith("image/")) ||
    (/\.jfif$/i.test(fileName) &&
      (!normalizedType || normalizedType === "application/octet-stream"));
}

async function uploadFile(userId: string, file: File, suffix: string) {
  const fileType = file.type.toLowerCase();
  const isGenericJfif = /\.jfif$/i.test(file.name) &&
    (!fileType || fileType === "application/octet-stream");
  const normalizedFile = fileType === "image/jfif" || isGenericJfif
    ? new File([file], file.name, { type: "image/jpeg", lastModified: file.lastModified })
    : file;
  const result = await uploadPrivateDocument(userId, normalizedFile, "kk-verification", suffix);
  return { path: result.path, url: result.url };
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const appUser = await ensureProfile(user);
    if (!appUser) {
      return NextResponse.json({ error: "KK profiling registration not found." }, { status: 404 });
    }

    const latestRegistration = await prisma.profilingRegistration.findFirst({
      where: { userId: appUser.id },
      orderBy: { submittedAt: "desc" },
    });

    if (!latestRegistration) {
      return NextResponse.json({ error: "KK profiling registration not found." }, { status: 404 });
    }
    if (latestRegistration.reviewStatus?.trim().toLowerCase() === "rejected") {
      return NextResponse.json(
        { error: "This registration was rejected and can no longer be edited or resubmitted. Contact Barangay Pico staff if you need clarification." },
        { status: 409 }
      );
    }

    const formData = await request.formData();
    const frontFile = formData.get("frontFile") as File | null;
    const backFile = formData.get("backFile") as File | null;
    const residencyFile = formData.get("residencyFile") as File | null;
    const residencyStatementConfirmed = formData.get("residencyStatementConfirmed") === "true";

    const uploads: Array<{ label: string; file: File }> = [];

    if (!frontFile || !backFile) {
      return NextResponse.json(
        { error: "Please upload both the front and back of your valid ID." },
        { status: 400 }
      );
    }

    if (!residencyFile) {
      return NextResponse.json(
        { error: "Please upload your Certificate of Residency." },
        { status: 400 }
      );
    }

    if (!residencyStatementConfirmed) {
      return NextResponse.json(
        { error: `Please confirm that your Certificate of Residency states you have lived in the barangay for at least ${MINIMUM_RESIDENCY_MONTHS_TEXT}.` },
        { status: 400 }
      );
    }

    if (!isImageType(frontFile.type, frontFile.name) || !isImageType(backFile.type, backFile.name)) {
      return NextResponse.json(
        { error: "Valid ID uploads must be image files (JPG/JFIF, PNG, or WEBP)." },
        { status: 400 }
      );
    }

    uploads.push({ label: "front", file: frontFile });
    uploads.push({ label: "back", file: backFile });
    uploads.push({ label: "residency", file: residencyFile });

    const uploadedFiles: Array<{ label: string; path: string; url: string | null }> = [];

    for (const upload of uploads) {
      if (upload.file.size > 10 * 1024 * 1024) {
        return NextResponse.json(
          { error: "Each file must be less than 10MB." },
          { status: 400 }
        );
      }

      const result = await uploadFile(user.id, upload.file, upload.label);
      uploadedFiles.push({ label: upload.label, path: result.path, url: result.url });
    }

    const updateData: Record<string, unknown> = {
      reviewStatus: "Pending",
      idDocumentType: "Valid ID + Certificate of Residency",
      submittedAt: new Date(),
    };

    updateData.idFrontFileUrl = uploadedFiles.find((file) => file.label === "front")?.url ?? null;
    updateData.idBackFileUrl = uploadedFiles.find((file) => file.label === "back")?.url ?? null;
    updateData.idSingleFileUrl = uploadedFiles.find((file) => file.label === "residency")?.url ?? null;

    const updatedRegistration = await prisma.$transaction(async (tx) => {
      const saved = await tx.profilingRegistration.update({
        where: { id: latestRegistration.id },
        data: updateData,
      });
      const latestReviewStatus = await syncKkProfileFromLatestRegistration(tx, appUser.id);
      await tx.user.update({
        where: { id: appUser.id },
        data: {
          kkStatus: getKkStatusFromReviewStatus(latestReviewStatus ?? saved.reviewStatus),
        },
      });
      return saved;
    });

    await refreshKkProfilingApplicationsAdminView();
    return NextResponse.json({
      success: true,
      files: uploadedFiles,
      reviewStatus: updatedRegistration.reviewStatus,
      idDocumentType: updatedRegistration.idDocumentType,
      idFrontFileUrl: updatedRegistration.idFrontFileUrl,
      idBackFileUrl: updatedRegistration.idBackFileUrl,
      idSingleFileUrl: updatedRegistration.idSingleFileUrl,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
