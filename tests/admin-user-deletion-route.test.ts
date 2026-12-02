import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  ensureProfile: vi.fn(),
  findFirst: vi.fn(),
  deleteUserCompletely: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findFirst: mocks.findFirst } },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ auth: { getUser: mocks.getUser } })),
}));
vi.mock("@/lib/auth", () => ({ ensureProfile: mocks.ensureProfile }));
vi.mock("@/lib/delete-user", () => ({
  deleteUserCompletely: mocks.deleteUserCompletely,
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { DELETE } from "@/app/api/admin/users/[id]/route";

describe("admin account deletion route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "auth-admin", email: "admin@example.com" } },
    });
    mocks.ensureProfile.mockResolvedValue({
      id: "admin-profile",
      role: "SUPER_ADMIN",
    });
    mocks.findFirst.mockResolvedValue(null);
    mocks.deleteUserCompletely.mockResolvedValue({
      authUserDeleted: true,
      databaseRowsDeleted: 1,
      storageObjectsRemoved: 2,
      userId: "target-profile",
    });
  });

  it("rejects deleting the currently signed-in admin", async () => {
    const response = await DELETE(new Request("http://localhost"), {
      params: Promise.resolve({ id: "admin-profile" }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "You cannot delete your own account.",
    });
    expect(mocks.deleteUserCompletely).not.toHaveBeenCalled();
  });

  it("deletes another user's account and revalidates the affected pages", async () => {
    const response = await DELETE(new Request("http://localhost"), {
      params: Promise.resolve({ id: "target-profile" }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      databaseRowsDeleted: 1,
      storageObjectsRemoved: 2,
    });
    expect(mocks.deleteUserCompletely).toHaveBeenCalledWith("target-profile");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/skeap-grantees");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/system-admin/users");
  });
});
