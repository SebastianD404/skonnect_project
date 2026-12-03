import "server-only";

import { getPrivateDocumentPath, PRIVATE_DOCUMENT_BUCKET } from "@/lib/private-documents";
import { prisma } from "@/lib/prisma";
import { createAdminClient } from "@/lib/supabase/admin";

const STORAGE_BUCKETS = new Set([
  "avatars",
  PRIVATE_DOCUMENT_BUCKET,
  "skeap-applications",
  "grantee-submissions",
  "public image",
  "revocation-proofs",
  "system-backups",
]);
const STORAGE_URL_PREFIX = "/storage/v1/object/";
const STORAGE_REMOVE_BATCH_SIZE = 100;
const CLEANUP_LOCK_MS = 10 * 60 * 1000;

type StorageReference = {
  bucket: string;
  reference: string;
};

type StorageObject = {
  bucket: string;
  path: string;
};

function isMissingStorageError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { message?: unknown; statusCode?: unknown };
  const message = typeof candidate.message === "string" ? candidate.message : "";
  const statusCode = Number(candidate.statusCode);
  return statusCode === 404 ||
    /object not found|file not found|bucket not found|no such object/i.test(message);
}

function assertSafePath(path: string) {
  const segments = path.split("/");
  if (
    !path ||
    path.startsWith("/") ||
    path.includes("\\") ||
    segments.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new Error("Stored file reference contains an unsafe storage path.");
  }
}

function decodePath(path: string) {
  try {
    const segments = path.split("/").map((segment) => decodeURIComponent(segment));
    const decoded = segments.join("/");
    assertSafePath(decoded);
    return decoded;
  } catch (error) {
    if (error instanceof Error && error.message.includes("unsafe storage path")) throw error;
    throw new Error("Stored file reference contains an invalid encoded path.");
  }
}

function getSupabaseOrigin() {
  const configuredUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!configuredUrl) return null;
  return new URL(configuredUrl).origin;
}

function parseStorageReference(reference: string, defaultBucket: string): StorageObject | null {
  const trimmed = reference.trim();
  if (!trimmed) return null;

  let pathname = trimmed;
  let sourceOrigin: string | null = null;
  try {
    const url = new URL(trimmed);
    pathname = url.pathname;
    sourceOrigin = url.origin;
  } catch {
    if (trimmed.startsWith(STORAGE_URL_PREFIX)) {
      const origin = getSupabaseOrigin();
      if (!origin) throw new Error("Supabase URL is not configured for storage cleanup.");
      const url = new URL(trimmed, origin);
      pathname = url.pathname;
      sourceOrigin = url.origin;
    }
  }

  const privateDocumentPrefix = "/api/private-documents/";
  if (pathname.startsWith(privateDocumentPrefix)) {
    const path = getPrivateDocumentPath(pathname);
    if (!path) throw new Error("Stored private-document reference is invalid.");
    return { bucket: PRIVATE_DOCUMENT_BUCKET, path };
  }

  if (pathname.startsWith(STORAGE_URL_PREFIX)) {
    const configuredOrigin = getSupabaseOrigin();
    if (!configuredOrigin || sourceOrigin !== configuredOrigin) return null;
    const [access, encodedBucket, ...encodedPath] = pathname
      .slice(STORAGE_URL_PREFIX.length)
      .split("/");
    if (!["public", "sign", "authenticated"].includes(access ?? "")) {
      throw new Error("Stored Supabase Storage URL uses an unsupported access path.");
    }
    let bucket: string;
    try {
      bucket = decodeURIComponent(encodedBucket ?? "");
    } catch {
      throw new Error("Stored Supabase Storage URL contains an invalid bucket.");
    }
    if (!STORAGE_BUCKETS.has(bucket)) {
      throw new Error(`Stored file references an unsupported Storage bucket: ${bucket || "(empty)"}.`);
    }
    return { bucket, path: decodePath(encodedPath.join("/")) };
  }

  if (sourceOrigin) return null;

  let bucket = defaultBucket;
  let path = trimmed.split(/[?#]/, 1)[0].replace(/^\/+/, "");
  if (path.startsWith(`${PRIVATE_DOCUMENT_BUCKET}/`)) {
    bucket = PRIVATE_DOCUMENT_BUCKET;
    path = path.slice(PRIVATE_DOCUMENT_BUCKET.length + 1);
  }
  if (!STORAGE_BUCKETS.has(bucket)) {
    throw new Error(`Stored file references an unsupported Storage bucket: ${bucket}.`);
  }
  assertSafePath(path);
  return { bucket, path };
}

function collectUploadReferences(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(collectUploadReferences);
  if (!value || typeof value !== "object") return [];

  return Object.entries(value).flatMap(([key, child]) => {
    if (
      typeof child === "string" &&
      /^(url|path|filePath|storagePath)$/i.test(key)
    ) {
      return [child];
    }
    return collectUploadReferences(child);
  });
}

function getUserStorageReferences(user: {
  avatarUrl: string | null;
  skeapApplications: Array<{
    enrollmentFileUrl: string;
    reportCardFileUrl: string;
    photoFileUrl: string | null;
    uploadedFiles: unknown;
  }>;
  profilingRegistrations: Array<{
    idFrontFileUrl: string | null;
    idBackFileUrl: string | null;
    idSingleFileUrl: string | null;
    birthCertificateFileUrl: string | null;
    photoFileUrl: string | null;
  }>;
  grantee: {
    revocationProofPath: string | null;
    exitClearanceUrl: string | null;
    submissions: Array<{ gradeFileUrl: string; coeFileUrl: string }>;
  } | null;
  announcements: Array<{ imageUrl: string | null }>;
  createdBackups: Array<{ storagePath: string | null }>;
}) {
  const references: StorageReference[] = [];
  const add = (reference: string | null | undefined, bucket: string) => {
    if (reference) references.push({ bucket, reference });
  };

  add(user.avatarUrl, "avatars");
  for (const application of user.skeapApplications) {
    add(application.enrollmentFileUrl, "skeap-applications");
    add(application.reportCardFileUrl, "skeap-applications");
    add(application.photoFileUrl, PRIVATE_DOCUMENT_BUCKET);
    for (const reference of collectUploadReferences(application.uploadedFiles)) {
      add(reference, PRIVATE_DOCUMENT_BUCKET);
    }
  }
  for (const registration of user.profilingRegistrations) {
    add(registration.idFrontFileUrl, PRIVATE_DOCUMENT_BUCKET);
    add(registration.idBackFileUrl, PRIVATE_DOCUMENT_BUCKET);
    add(registration.idSingleFileUrl, PRIVATE_DOCUMENT_BUCKET);
    add(registration.birthCertificateFileUrl, PRIVATE_DOCUMENT_BUCKET);
    add(registration.photoFileUrl, PRIVATE_DOCUMENT_BUCKET);
  }
  if (user.grantee) {
    add(user.grantee.revocationProofPath, "revocation-proofs");
    add(user.grantee.exitClearanceUrl, PRIVATE_DOCUMENT_BUCKET);
    for (const submission of user.grantee.submissions) {
      add(submission.gradeFileUrl, "grantee-submissions");
      add(submission.coeFileUrl, "grantee-submissions");
    }
  }
  for (const announcement of user.announcements) add(announcement.imageUrl, "public image");
  for (const backup of user.createdBackups) add(backup.storagePath, "system-backups");

  const objects = new Map<string, StorageObject>();
  for (const reference of references) {
    const object = parseStorageReference(reference.reference, reference.bucket);
    if (object) objects.set(`${object.bucket}\0${object.path}`, object);
  }
  return [...objects.values()];
}

async function removeStorageObjects(objects: StorageObject[]) {
  if (objects.length === 0) return 0;
  const admin = createAdminClient();
  const pathsByBucket = new Map<string, string[]>();
  for (const object of objects) {
    const paths = pathsByBucket.get(object.bucket) ?? [];
    paths.push(object.path);
    pathsByBucket.set(object.bucket, paths);
  }

  const failures: string[] = [];
  for (const [bucket, paths] of pathsByBucket) {
    for (let offset = 0; offset < paths.length; offset += STORAGE_REMOVE_BATCH_SIZE) {
      const batch = paths.slice(offset, offset + STORAGE_REMOVE_BATCH_SIZE);
      try {
        const { error } = await admin.storage.from(bucket).remove(batch);
        if (error && !isMissingStorageError(error)) {
          failures.push(`${bucket}: ${error.message}`);
        }
      } catch (error) {
        if (!isMissingStorageError(error)) {
          failures.push(`${bucket}: ${error instanceof Error ? error.message : "Storage request failed."}`);
        }
      }
    }
  }

  if (failures.length > 0) {
    throw new Error(`Could not remove all user storage objects: ${failures.join("; ")}`);
  }
  return objects.length;
}

async function findAuthUserId(
  auth: ReturnType<typeof createAdminClient>["auth"],
  candidateIds: string[],
  email: string | null,
) {
  for (const candidateId of [...new Set(candidateIds.filter(Boolean))]) {
    const { data, error } = await auth.admin.getUserById(candidateId);
    if (data.user) return data.user.id;
    if (error && error.status !== 404) throw error;
  }

  if (!email) return null;
  const normalizedEmail = email.trim().toLowerCase();
  const perPage = 1000;
  for (let page = 1; ; page += 1) {
    const { data, error } = await auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const user = data.users.find((candidate) => candidate.email?.toLowerCase() === normalizedEmail);
    if (user) return user.id;
    if (data.users.length < perPage) return null;
  }
}

export async function deleteUserCompletely(targetUserId: string) {
  if (!targetUserId.trim()) throw new Error("A user id is required.");

  const user = await prisma.user.findFirst({
    where: { OR: [{ id: targetUserId }, { authId: targetUserId }] },
    select: {
      id: true,
      authId: true,
      email: true,
      avatarUrl: true,
      skeapApplications: {
        select: {
          enrollmentFileUrl: true,
          reportCardFileUrl: true,
          photoFileUrl: true,
          uploadedFiles: true,
        },
      },
      profilingRegistrations: {
        select: {
          idFrontFileUrl: true,
          idBackFileUrl: true,
          idSingleFileUrl: true,
          birthCertificateFileUrl: true,
          photoFileUrl: true,
        },
      },
      grantee: {
        select: {
          revocationProofPath: true,
          exitClearanceUrl: true,
          submissions: { select: { gradeFileUrl: true, coeFileUrl: true } },
        },
      },
      announcements: { select: { imageUrl: true } },
      createdBackups: { select: { storagePath: true } },
    },
  });

  const storageObjects = user ? getUserStorageReferences(user) : [];
  const removedStorageObjects = await removeStorageObjects(storageObjects);

  const admin = createAdminClient();
  const authUserId = await findAuthUserId(
    admin.auth,
    [user?.authId ?? "", targetUserId],
    user?.email ?? null,
  );
  if (authUserId) {
    const { error } = await admin.auth.admin.deleteUser(authUserId);
    if (error && error.status !== 404) throw error;
  }

  const deleted = await prisma.user.deleteMany({
    where: {
      OR: [
        { id: targetUserId },
        { authId: targetUserId },
        ...(user ? [{ email: user.email }] : []),
      ],
    },
  });

  return {
    authUserDeleted: Boolean(authUserId),
    databaseRowsDeleted: deleted.count,
    storageObjectsRemoved: removedStorageObjects,
    userId: user?.id ?? targetUserId,
  };
}

function isDemoAccount(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  return normalizedEmail.endsWith("@skonnect.demo") ||
    normalizedEmail.endsWith("@demo.skonnect.invalid");
}

export async function reconcileOrphanedUsers(
  options: { dryRun?: boolean } = {},
) {
  const admin = createAdminClient();
  const authUserIds = new Set<string>();
  const authEmails = new Set<string>();
  const perPage = 1000;

  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    for (const authUser of data.users) {
      authUserIds.add(authUser.id);
      if (authUser.email) authEmails.add(authUser.email.trim().toLowerCase());
    }
    if (data.users.length < perPage) break;
  }

  const databaseUsers = await prisma.user.findMany({
    select: { id: true, authId: true, email: true },
  });
  const orphanedUsers = databaseUsers.filter((user) =>
    !isDemoAccount(user.email) &&
    !authUserIds.has(user.id) &&
    !authUserIds.has(user.authId) &&
    !authEmails.has(user.email.trim().toLowerCase()),
  );
  if (options.dryRun) {
    return {
      examined: databaseUsers.length,
      orphaned: orphanedUsers.length,
      deleted: 0,
      storageObjectsQueued: 0,
      dryRun: true,
    };
  }

  let deleted = 0;
  let storageObjectsQueued = 0;
  for (const orphan of orphanedUsers) {
    const user = await prisma.user.findUnique({
      where: { id: orphan.id },
      select: {
        id: true,
        authId: true,
        email: true,
        avatarUrl: true,
        skeapApplications: {
          select: {
            enrollmentFileUrl: true,
            reportCardFileUrl: true,
            photoFileUrl: true,
            uploadedFiles: true,
          },
        },
        profilingRegistrations: {
          select: {
            idFrontFileUrl: true,
            idBackFileUrl: true,
            idSingleFileUrl: true,
            birthCertificateFileUrl: true,
            photoFileUrl: true,
          },
        },
        grantee: {
          select: {
            revocationProofPath: true,
            exitClearanceUrl: true,
            submissions: { select: { gradeFileUrl: true, coeFileUrl: true } },
          },
        },
        announcements: { select: { imageUrl: true } },
        createdBackups: { select: { storagePath: true } },
      },
    });
    if (!user || isDemoAccount(user.email)) continue;

    const currentAuthUserId = await findAuthUserId(
      admin.auth,
      [user.authId, user.id],
      user.email,
    );
    if (currentAuthUserId) continue;

    const storageObjects = getUserStorageReferences(user);
    await prisma.$transaction(async (transaction) => {
      if (storageObjects.length > 0) {
        await transaction.userStorageCleanupQueue.create({
          data: {
            authUserId: user.authId,
            objects: storageObjects.map(({ bucket, path }) => ({ bucket, reference: path })),
          },
        });
      }
      await transaction.user.delete({ where: { id: user.id } });
    });
    deleted += 1;
    storageObjectsQueued += storageObjects.length;
  }

  return {
    examined: databaseUsers.length,
    orphaned: orphanedUsers.length,
    deleted,
    storageObjectsQueued,
    dryRun: false,
  };
}

function queueReferences(value: unknown): StorageObject[] {
  if (!Array.isArray(value)) throw new Error("Storage cleanup queue entry is malformed.");
  const objects = new Map<string, StorageObject>();
  for (const item of value) {
    if (
      !item ||
      typeof item !== "object" ||
      !("bucket" in item) ||
      !("reference" in item) ||
      typeof item.bucket !== "string" ||
      typeof item.reference !== "string"
    ) {
      throw new Error("Storage cleanup queue contains an invalid object reference.");
    }
    const object = parseStorageReference(item.reference, item.bucket);
    if (object) objects.set(`${object.bucket}\0${object.path}`, object);
  }
  return [...objects.values()];
}

export async function processUserStorageCleanupQueue(limit = 25) {
  const now = new Date();
  const available = await prisma.userStorageCleanupQueue.findMany({
    where: {
      processedAt: null,
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true, objects: true },
  });
  let processed = 0;
  let failed = 0;

  for (const item of available) {
    const lockedUntil = new Date(Date.now() + CLEANUP_LOCK_MS);
    const claim = await prisma.userStorageCleanupQueue.updateMany({
      where: {
        id: item.id,
        processedAt: null,
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: new Date() } }],
      },
      data: { lockedUntil, attempts: { increment: 1 } },
    });
    if (claim.count === 0) continue;

    try {
      await removeStorageObjects(queueReferences(item.objects));
      await prisma.userStorageCleanupQueue.update({
        where: { id: item.id },
        data: { processedAt: new Date(), lockedUntil: null, lastError: null },
      });
      processed += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Storage cleanup failed.";
      console.error("Queued user storage cleanup failed.", { queueId: item.id, error });
      await prisma.userStorageCleanupQueue.update({
        where: { id: item.id },
        data: {
          lockedUntil: new Date(Date.now() + CLEANUP_LOCK_MS),
          lastError: message.slice(0, 2000),
        },
      });
      failed += 1;
    }
  }

  return { checked: available.length, processed, failed };
}
