import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  termScheduleFindMany: vi.fn(),
  semesterFindFirst: vi.fn(),
  semesterFindUnique: vi.fn(),
  budgetFindUnique: vi.fn(),
  payoutCount: vi.fn(),
  payoutAggregate: vi.fn(),
  granteeFindMany: vi.fn(),
  skeapApplicationFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    academicTermSchedule: { findMany: mocks.termScheduleFindMany },
    semester: {
      findFirst: mocks.semesterFindFirst,
      findUnique: mocks.semesterFindUnique,
    },
    adminSettings: { findUnique: mocks.budgetFindUnique },
    accountingPayout: {
      count: mocks.payoutCount,
      aggregate: mocks.payoutAggregate,
    },
    grantee: { findMany: mocks.granteeFindMany },
    skeapApplication: { findMany: mocks.skeapApplicationFindMany },
  },
}));

import { getSemesterAccountingSummary } from "@/lib/accounting/semester-summary";

describe("getSemesterAccountingSummary", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.termScheduleFindMany.mockResolvedValue([]);
    mocks.granteeFindMany.mockResolvedValue([]);
    mocks.skeapApplicationFindMany.mockResolvedValue([]);
  });

  it("uses the current accounting term and saved budget to compute claimed remaining funds", async () => {
    const now = new Date();
    mocks.termScheduleFindMany.mockResolvedValue([{
      semester: "2026-2027 Second Semester",
      opensAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
      closesAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
    }]);
    mocks.semesterFindFirst.mockResolvedValue({
      id: "semester-current",
      name: "2026-2027 Second Semester",
    });
    mocks.budgetFindUnique.mockResolvedValue({ totalBudget: 1_000_000 });
    mocks.payoutCount.mockResolvedValue(3);
    mocks.payoutAggregate.mockImplementation(({ where }) =>
      Promise.resolve({ _sum: { amount: where.status === "CONFIRMED" ? 15_000 : 0 } }),
    );
    mocks.granteeFindMany.mockResolvedValue(Array.from({ length: 2 }, (_, index) => ({
      id: `grantee-${index + 1}`,
      userId: `user-${index + 1}`,
      entryAcademicYear: "2026-2027",
      entrySemester: "Second Semester",
      dateEnrolled: now,
      user: {
        fullName: `Scholar ${index + 1}`,
        kkProfile: {
          firstName: `Scholar${index + 1}`,
          middleName: null,
          lastName: `Name${index + 1}`,
        },
      },
      submissions: [{
        semester: "2026-2027 Second Semester",
        status: "APPROVED",
        submittedAt: now,
      }],
      payout: {
        amount: 5_000,
        status: "DISBURSED_UNCONFIRMED",
        semester: "2026-2027 Second Semester",
      },
    })));
    mocks.skeapApplicationFindMany.mockResolvedValue([]);

    const summary = await getSemesterAccountingSummary();

    expect(summary).toEqual({
      semester: "2026-2027 Second Semester",
      semesterId: "semester-current",
      allocatedBudget: 1_000_000,
      disbursedCount: 3,
      totalDisbursed: 15_000,
      unclaimedCount: 2,
      totalUnclaimed: 10_000,
      fundLeft: 985_000,
    });
    expect(mocks.budgetFindUnique).toHaveBeenCalledWith({
      where: { key: "semester_budget:semester-current" },
      select: { totalBudget: true },
    });
  });

  it("keeps historical budget and remaining funds unset when there is no saved allocation", async () => {
    mocks.semesterFindUnique.mockResolvedValue(null);
    mocks.semesterFindFirst.mockResolvedValue({
      id: "semester-historical",
      name: "2025-2026 First Semester",
    });
    mocks.budgetFindUnique.mockResolvedValue(null);
    mocks.payoutCount.mockResolvedValue(0);
    mocks.payoutAggregate.mockResolvedValue({ _sum: { amount: null } });
    mocks.granteeFindMany.mockResolvedValue([]);

    const summary = await getSemesterAccountingSummary("2025-2026 First Semester");

    expect(summary).toMatchObject({
      allocatedBudget: null,
      disbursedCount: 0,
      totalDisbursed: 0,
      unclaimedCount: 0,
      totalUnclaimed: 0,
      fundLeft: null,
    });
    expect(mocks.budgetFindUnique).toHaveBeenCalledWith({
      where: { key: "semester_budget:semester-historical" },
      select: { totalBudget: true },
    });
  });
});
