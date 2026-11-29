import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  ensureProfile: vi.fn(),
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  findUniqueOrThrow: vi.fn(),
  transaction: vi.fn(),
  refreshActiveGranteesMV: vi.fn(),
  writeAuditLog: vi.fn(),
  writeGranteeSubmissionNotification: vi.fn(),
  sendGranteeSubmissionReviewEmail: vi.fn(),
  notifyGranteePhysicalCtcStatus: vi.fn(),
  syncSkeapComplianceProbation: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mocks.getUser } }),
}));
vi.mock("@/lib/auth", () => ({ ensureProfile: mocks.ensureProfile }));
vi.mock("@/lib/audit/logger", () => ({ writeAuditLog: mocks.writeAuditLog }));
vi.mock("@/lib/prisma", () => ({
  hasGranteeColumn: () => true,
  prisma: {
    submission: { findUnique: mocks.findUnique },
    $transaction: mocks.transaction,
  },
}));
vi.mock("@/lib/grantee-archive-view", () => ({ refreshInactiveGranteesView: vi.fn() }));
vi.mock("@/lib/active-grantees-mv", () => ({
  refreshActiveGranteesMV: mocks.refreshActiveGranteesMV,
}));
vi.mock("@/lib/grantee-role", () => ({ downgradeInactiveGranteeRole: vi.fn() }));
vi.mock("@/lib/skeap-revocation", () => ({
  getSkeapRevocationReasonLabel: vi.fn(),
  isSkeapRevocationReason: vi.fn(),
}));
vi.mock("@/lib/skeap-revocation-proof", () => ({
  InvalidSkeapRevocationProofError: class InvalidSkeapRevocationProofError extends Error {},
  storeSkeapRevocationProof: vi.fn(),
}));
vi.mock("@/lib/skeap-revocation-email", () => ({ sendSkeapRevocationEmail: vi.fn() }));
vi.mock("@/lib/grantee-submission-notifications", () => ({
  notifyGranteePhysicalCtcStatus: mocks.notifyGranteePhysicalCtcStatus,
  sendGranteeSubmissionReviewEmail: mocks.sendGranteeSubmissionReviewEmail,
  writeGranteeSubmissionNotification: mocks.writeGranteeSubmissionNotification,
}));
vi.mock("@/lib/grantee-graduation-readiness", () => ({
  getGranteeGraduationProgress: vi.fn(),
}));
vi.mock("@/lib/skeap-compliance-probation", () => ({
  syncSkeapComplianceProbation: mocks.syncSkeapComplianceProbation,
}));
vi.mock("@/lib/skeap-application-guard", () => ({
  buildIdentityFingerprint: vi.fn(),
  parseSkeapApplicantName: vi.fn(),
}));

import { POST } from "@/app/api/admin/submissions/[id]/review/route";

describe("admin staged submission reviews", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "admin-auth-id" } } });
    mocks.ensureProfile.mockResolvedValue({ id: "admin-id", role: "SK_OFFICIAL" });
    mocks.findUnique.mockResolvedValue({
      id: "submission-1",
      semester: "2026-2027 First Semester",
      coeFileUrl: "coe.pdf",
      gradeFileUrl: "grade-report.pdf",
      flaggedFields: [],
      status: "PENDING",
      coeStatus: "PENDING",
      gradesStatus: "PENDING",
      reviewNotes: null,
      coeReviewNotes: "COE was previously verified.",
      gradesReviewNotes: null,
      requiresStrictManualReview: false,
      grantee: {
        id: "grantee-1",
        status: "ACTIVE",
        userId: "grantee-user-1",
        user: { id: "grantee-user-1", email: "grantee@example.test", fullName: "Example Grantee" },
      },
    });
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.findUniqueOrThrow.mockResolvedValue({
      id: "submission-1",
      status: "RETURNED_FOR_EDIT",
      coeStatus: "APPROVED",
      gradesStatus: "RETURNED_FOR_EDIT",
      coeReviewNotes: "COE was previously verified.",
      gradesReviewNotes: "Please upload a clearer grade report.",
      flaggedFields: ["GRADE_REPORT"],
    });
    mocks.transaction.mockImplementation(async (callback) =>
      callback({
        submission: {
          findUnique: mocks.findUnique,
          updateMany: mocks.updateMany,
          findUniqueOrThrow: mocks.findUniqueOrThrow,
        },
        notification: {},
      })
    );
    mocks.refreshActiveGranteesMV.mockResolvedValue(undefined);
    mocks.sendGranteeSubmissionReviewEmail.mockResolvedValue([]);
    mocks.syncSkeapComplianceProbation.mockResolvedValue(undefined);
  });

  it("persists an approved sibling and its notes when returning the other requirement", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/admin/submissions/submission-1/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "COMMIT_PACKAGE_REVIEW",
          coeDecision: "APPROVED",
          coeNotes: "",
          gradeDecision: "RETURN",
          gradeNotes: "Please upload a clearer grade report.",
        }),
      }),
      { params: Promise.resolve({ id: "submission-1" }) },
    );

    expect(response.status).toBe(200);
    const [{ data }] = mocks.updateMany.mock.calls[0];
    expect(data).toMatchObject({
      status: "RETURNED_FOR_EDIT",
      coeStatus: "APPROVED",
      gradesStatus: "RETURNED_FOR_EDIT",
      coeReviewNotes: "COE was previously verified.",
      gradesReviewNotes: "Please upload a clearer grade report.",
    });
  });
});
