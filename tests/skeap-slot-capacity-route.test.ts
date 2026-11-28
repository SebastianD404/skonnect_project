import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  ensureProfile: vi.fn(),
  transaction: vi.fn(),
  getSkeapCapacitySnapshot: vi.fn(),
  getSkeapWaitlistSnapshot: vi.fn(),
  lockSkeapCapacity: vi.fn(),
  setSkeapMaxSlots: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ auth: { getUser: mocks.getUser } })),
}));
vi.mock("@/lib/auth", () => ({ ensureProfile: mocks.ensureProfile }));
vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: mocks.transaction },
}));
vi.mock("@/lib/skeap-capacity", () => ({
  DEFAULT_SKEAP_MAX_SLOTS: 55,
  SKEAP_MAX_SLOTS_KEY: "SKEAP_MAX_SLOTS",
  getSkeapCapacitySnapshot: mocks.getSkeapCapacitySnapshot,
  lockSkeapCapacity: mocks.lockSkeapCapacity,
  setSkeapMaxSlots: mocks.setSkeapMaxSlots,
}));
vi.mock("@/lib/skeap-waitlist", () => ({
  getSkeapWaitlistSnapshot: mocks.getSkeapWaitlistSnapshot,
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { PATCH } from "@/app/api/admin/settings/slots/route";

describe("SKEAP slot capacity settings route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "admin-auth-id" } } });
    mocks.ensureProfile.mockResolvedValue({ id: "admin-1", role: "SK_OFFICIAL" });
    mocks.transaction.mockImplementation(async (callback: (tx: object) => unknown) => callback({}));
    mocks.getSkeapCapacitySnapshot.mockResolvedValue({ activeCount: 50, maxSlots: 55 });
    mocks.getSkeapWaitlistSnapshot.mockResolvedValue({ offeredCount: 4, isClosed: false });
    mocks.setSkeapMaxSlots.mockImplementation(async (value: number) => ({
      key: "SKEAP_MAX_SLOTS",
      value,
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    }));
  });

  it("allows lowering capacity below active and offered slots and clamps open slots to zero", async () => {
    const response = await PATCH(new Request("http://localhost/api/admin/settings/slots", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: 0 }),
    }));

    if (!response) throw new Error("The capacity route returned no response.");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      value: 0,
      activeCount: 50,
      offeredCount: 4,
      openSlotCount: 0,
    });
    expect(mocks.setSkeapMaxSlots).toHaveBeenCalledWith(0, expect.anything());
  });
});
