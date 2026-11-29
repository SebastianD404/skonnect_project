import { SubmissionStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  computeComplianceProbationDeadline,
  formatComplianceProbationDeadline,
  getComplianceProbationCountdown,
  isSkeapSubmissionNonCompliant,
} from "@/lib/skeap-compliance-probation";

describe("SKEAP compliance probation deadlines", () => {
  it("adds calendar days in Manila and closes at 5:00 PM PHT", () => {
    const deadline = computeComplianceProbationDeadline(
      new Date("2026-11-29T17:30:00.000Z"),
      1,
    );

    expect(deadline.toISOString()).toBe("2026-12-01T09:00:00.000Z");
    expect(formatComplianceProbationDeadline(deadline)).toBe(
      "December 1, 2026 at 5:00 PM PHT",
    );
  });

  it("rejects invalid probation windows and formats a countdown", () => {
    expect(() => computeComplianceProbationDeadline(new Date(), 0)).toThrow(RangeError);
    expect(
      getComplianceProbationCountdown(
        new Date("2026-12-01T10:30:00.000Z"),
        new Date("2026-12-01T09:00:00.000Z"),
      ),
    ).toBe("1h 30m remaining");
  });

  it("recognizes missing and returned requirements as non-compliant", () => {
    expect(isSkeapSubmissionNonCompliant(null)).toBe(true);
    expect(
      isSkeapSubmissionNonCompliant({
        coeFileUrl: "coe.pdf",
        gradeFileUrl: "grades.pdf",
        status: SubmissionStatus.RETURNED_FOR_EDIT,
        coeStatus: SubmissionStatus.APPROVED,
        gradesStatus: SubmissionStatus.APPROVED,
      }),
    ).toBe(true);
    expect(
      isSkeapSubmissionNonCompliant({
        coeFileUrl: "coe.pdf",
        gradeFileUrl: "grades.pdf",
        status: SubmissionStatus.APPROVED,
        coeStatus: SubmissionStatus.APPROVED,
        gradesStatus: SubmissionStatus.APPROVED,
      }),
    ).toBe(false);
  });
});
