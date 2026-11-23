import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  ensureProfile: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ auth: { getUser: mocks.getUser } })),
}));
vi.mock("@/lib/auth", () => ({ ensureProfile: mocks.ensureProfile }));

import { dynamic, GET, revalidate } from "@/app/api/admin/accounting/export/route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: null } });
});

describe("accounting payroll export route", () => {
  it("does not cache an unauthenticated response", async () => {
    const response = await GET(new Request("http://localhost/api/admin/accounting/export"));

    expect(dynamic).toBe("force-dynamic");
    expect(revalidate).toBe(0);
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
  });
});
