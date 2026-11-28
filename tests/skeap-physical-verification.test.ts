import { describe, expect, it } from "vitest";
import {
  buildPhysicalVerificationNoticeBody,
  formatPhysicalVerificationDeadline,
} from "@/lib/skeap-physical-verification";

describe("SKEAP physical verification notices", () => {
  it("formats deadlines in Philippine time and includes the required Hall instructions", () => {
    const deadline = new Date("2026-12-05T09:00:00.000Z");
    const body = buildPhysicalVerificationNoticeBody(deadline);

    expect(formatPhysicalVerificationDeadline(deadline)).toBe("December 5, 2026 at 5:00 PM");
    expect(body).toContain("The deadline for physical cross-matching is December 5, 2026 at 5:00 PM PHT");
    expect(body).toContain("physical original / Certified True Copy (CTC) documents");
    expect(body).toContain("Barangay Pico Hall");
  });
});
