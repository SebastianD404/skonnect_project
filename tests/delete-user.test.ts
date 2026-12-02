import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  deleteMany: vi.fn(),
  getUserById: vi.fn(),
  deleteAuthUser: vi.fn(),
  storageFrom: vi.fn(),
  storageRemove: vi.fn(),
  queueFindMany: vi.fn(),
  queueUpdateMany: vi.fn(),
  queueUpdate: vi.fn(),
  events: [] as string[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/private-documents", () => ({
  PRIVATE_DOCUMENT_BUCKET: "private-documents",
  getPrivateDocumentPath: (value: string) => {
    const prefix = "/api/private-documents/";
    return value.startsWith(prefix) ? value.slice(prefix.length) : null;
  },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findFirst: mocks.findFirst,
      deleteMany: mocks.deleteMany,
    },
    userStorageCleanupQueue: {
      findMany: mocks.queueFindMany,
      updateMany: mocks.queueUpdateMany,
      update: mocks.queueUpdate,
    },
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: { from: mocks.storageFrom },
    auth: {
      admin: {
        getUserById: mocks.getUserById,
        listUsers: vi.fn(),
        deleteUser: mocks.deleteAuthUser,
      },
    },
  }),
}));

import {
  deleteUserCompletely,
  processUserStorageCleanupQueue,
} from "@/lib/delete-user";

describe("deleteUserCompletely", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.events.length = 0;
    mocks.findFirst.mockResolvedValue({
      id: "profile-1",
      authId: "auth-1",
      email: "person@example.com",
      avatarUrl: "avatar-1.png",
      skeapApplications: [{
        enrollmentFileUrl: "application/enrollment.pdf",
        reportCardFileUrl: "application/grades.pdf",
        photoFileUrl: "/api/private-documents/skeap-applications/auth-1/photo.png",
        uploadedFiles: {
          kkIdFront: { url: "/api/private-documents/skeap-applications/auth-1/front.png" },
        },
      }],
      profilingRegistrations: [],
      grantee: {
        revocationProofPath: "grantee-1/proof.pdf",
        exitClearanceUrl: null,
        submissions: [{ gradeFileUrl: "grantee-submissions/auth-1/grades.pdf", coeFileUrl: "grantee-submissions/auth-1/coe.pdf" }],
      },
      announcements: [],
      createdBackups: [],
    });
    mocks.getUserById.mockResolvedValue({
      data: { user: { id: "auth-1" } },
      error: null,
    });
    mocks.storageFrom.mockImplementation((bucket: string) => ({
      remove: (paths: string[]) => {
        mocks.events.push(`storage:${bucket}`);
        return mocks.storageRemove(bucket, paths);
      },
    }));
    mocks.storageRemove.mockResolvedValue({ error: null });
    mocks.queueFindMany.mockResolvedValue([]);
    mocks.queueUpdateMany.mockResolvedValue({ count: 1 });
    mocks.queueUpdate.mockResolvedValue({});
    mocks.deleteAuthUser.mockImplementation(async () => {
      mocks.events.push("auth");
      return { error: null };
    });
    mocks.deleteMany.mockImplementation(async () => {
      mocks.events.push("database");
      return { count: 1 };
    });
  });

  it("removes owned files before deleting Auth and database records", async () => {
    const result = await deleteUserCompletely("profile-1");

    expect(mocks.storageRemove).toHaveBeenCalledWith("private-documents", [
      "skeap-applications/auth-1/photo.png",
      "skeap-applications/auth-1/front.png",
    ]);
    expect(mocks.storageRemove).toHaveBeenCalledWith("avatars", ["avatar-1.png"]);
    expect(mocks.events.indexOf("auth")).toBeGreaterThan(mocks.events.findIndex((event) => event.startsWith("storage:")));
    expect(mocks.events.indexOf("database")).toBeGreaterThan(mocks.events.indexOf("auth"));
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { id: "profile-1" },
          { authId: "profile-1" },
          { email: "person@example.com" },
        ],
      },
    });
    expect(result.databaseRowsDeleted).toBe(1);
    expect(result.storageObjectsRemoved).toBe(8);
  });

  it("treats already-missing storage files as cleaned up", async () => {
    mocks.storageRemove.mockResolvedValue({
      error: { statusCode: "404", message: "Object not found" },
    });

    await expect(deleteUserCompletely("profile-1")).resolves.toMatchObject({
      authUserDeleted: true,
      databaseRowsDeleted: 1,
    });
  });

  it("retries queued storage cleanup and marks successful work processed", async () => {
    mocks.queueFindMany.mockResolvedValue([{
      id: "queue-1",
      objects: [{ bucket: "avatars", reference: "queued-avatar.png" }],
    }]);

    await expect(processUserStorageCleanupQueue()).resolves.toEqual({
      checked: 1,
      processed: 1,
      failed: 0,
    });
    expect(mocks.storageRemove).toHaveBeenCalledWith("avatars", ["queued-avatar.png"]);
    expect(mocks.queueUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "queue-1" },
      data: expect.objectContaining({ processedAt: expect.any(Date), lockedUntil: null, lastError: null }),
    }));
  });
});
