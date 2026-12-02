import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  ensureProfile: vi.fn(),
  getExport: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ auth: { getUser: mocks.getUser } })),
}));
vi.mock("@/lib/auth", () => ({
  ensureProfile: mocks.ensureProfile,
}));
vi.mock("@/lib/skeap-application-pdf-export", () => ({
  getSkeapApplicationPdfExport: mocks.getExport,
}));

import { GET } from "@/app/api/admin/skeap-applications/[id]/download/route";

describe("admin SKEAP application PDF download route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "official-auth-id" } } });
    mocks.ensureProfile.mockResolvedValue({ id: "official-1", role: "SK_OFFICIAL" });
    mocks.getExport.mockResolvedValue({
      filename: "SKEAP-Application-Castro-Shannah.pdf",
      bytes: new TextEncoder().encode("%PDF-1.7\n"),
    });
  });

  it("uses the same JSON transport as application downloads to avoid native PDF interception", async () => {
    const response = await GET(
      new NextRequest("http://localhost/api/admin/skeap-applications/application-1/download"),
      { params: Promise.resolve({ id: "application-1" }) }
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(await response.json()).toEqual({
      filename: "SKEAP-Application-Castro-Shannah.pdf",
      pdfBase64: Buffer.from("%PDF-1.7\n").toString("base64"),
    });
  });
});
