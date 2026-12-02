import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  memberQuery: vi.fn(),
  rawQuery: vi.fn(),
  granteeFindMany: vi.fn(),
  userFindMany: vi.fn(),
  semesterFindFirst: vi.fn(),
  semesterFindUnique: vi.fn(),
  budgetFindUnique: vi.fn(),
  accountingPayoutAggregate: vi.fn(),
  accountingPayoutCount: vi.fn(),
  academicTermScheduleFindMany: vi.fn(),
  skeapApplicationFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: mocks.memberQuery,
    $queryRawUnsafe: mocks.rawQuery,
    grantee: { findMany: mocks.granteeFindMany },
    user: { findMany: mocks.userFindMany },
    semester: {
      findFirst: mocks.semesterFindFirst,
      findUnique: mocks.semesterFindUnique,
    },
    adminSettings: { findUnique: mocks.budgetFindUnique },
    accountingPayout: {
      aggregate: mocks.accountingPayoutAggregate,
      count: mocks.accountingPayoutCount,
    },
    academicTermSchedule: { findMany: mocks.academicTermScheduleFindMany },
    skeapApplication: { findMany: mocks.skeapApplicationFindMany },
  },
}));

import { buildReportDataset } from "@/lib/report-dataset";

describe("buildReportDataset", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.academicTermScheduleFindMany.mockResolvedValue([]);
    mocks.skeapApplicationFindMany.mockResolvedValue([]);
  });

  it("uses the export column definitions and computes summaries from the full KK dataset", async () => {
    mocks.memberQuery.mockResolvedValue([
      {
        fullName: "Resident One",
        email: "one@example.com",
        contactNumber: "555-0101",
        age: 20,
        youthAgeGroup: "Core Youth (18–24)",
        youthClassification: "In school Youth",
        workStatus: "Student",
        registeredSKVoter: "Yes",
        reviewStatus: "Approved",
        submittedAt: new Date("2026-01-01T00:00:00.000Z"),
        sex: "Male",
      },
      {
        fullName: "Resident Two",
        email: "two@example.com",
        contactNumber: "555-0102",
        age: 21,
        youthAgeGroup: "Core Youth (18–24)",
        youthClassification: "Out of School Youth",
        workStatus: "Working",
        registeredSKVoter: "No",
        reviewStatus: "Approved",
        submittedAt: new Date("2026-01-02T00:00:00.000Z"),
        sex: "Female",
      },
      {
        fullName: "Resident Three",
        email: "three@example.com",
        contactNumber: "555-0103",
        age: 22,
        youthAgeGroup: "Core Youth (18–24)",
        youthClassification: "OUT-OF-SCHOOL YOUTH",
        workStatus: "Unemployed",
        registeredSKVoter: "No",
        reviewStatus: "Approved",
        submittedAt: new Date("2026-01-03T00:00:00.000Z"),
        sex: "Male",
      },
      {
        fullName: "Resident Four",
        email: "four@example.com",
        contactNumber: "555-0104",
        age: 23,
        youthAgeGroup: "Core Youth (18–24)",
        youthClassification: "osy",
        workStatus: "Unemployed",
        registeredSKVoter: "No",
        reviewStatus: "Approved",
        submittedAt: new Date("2026-01-04T00:00:00.000Z"),
        sex: "Unspecified",
      },
    ]);

    const dataset = await buildReportDataset("full_kk_census", { filter: "all_approved" });

    expect(dataset.title).toBe("Full KK Census Masterlist");
    expect(dataset.columns.map(({ header }) => header)).toEqual([
      "Name",
      "Email",
      "Contact Number",
      "Age",
      "Age Group",
      "Classification",
      "Work Status",
      "SK Voter",
      "Status",
      "Submitted Date",
    ]);
    expect(dataset.rows).toHaveLength(4);
    expect(dataset.totalCount).toBe(4);
    expect(dataset.summaryMetrics).toEqual([
      {
        id: "total-records",
        label: "Total Records",
        value: 4,
        subtitle: "Records matching this report's filters",
      },
      {
        id: "in-school-youth",
        label: "In-School Youth",
        value: 1,
        subtitle: "25.0% of records",
        progressPct: 25,
        tone: "teal",
      },
      {
        id: "out-of-school-youth",
        label: "Out-of-School Youth",
        value: 3,
        subtitle: "75.0% of records",
        progressPct: 75,
        tone: "slate",
      },
      {
        kind: "split",
        id: "gender",
        label: "Male / Female",
        leftValue: 2,
        rightValue: 1,
        leftLabel: "Male",
        rightLabel: "Female",
        leftPct: 50,
        rightPct: 25,
      },
    ]);
  });

  it("uses zero percentages for census gender splits when there are no records", async () => {
    mocks.memberQuery.mockResolvedValue([]);

    const dataset = await buildReportDataset("full_kk_census", { filter: "all_approved" });

    expect(dataset.summaryMetrics[3]).toMatchObject({
      kind: "split",
      id: "gender",
      leftValue: 0,
      rightValue: 0,
      leftPct: 0,
      rightPct: 0,
    });
  });

  it("uses only current scholar fields and approved SKEAP application details", async () => {
    mocks.rawQuery.mockResolvedValue([{ source: "profile", recordId: "grantee-1", userId: "user-1" }]);
    mocks.granteeFindMany.mockResolvedValue([{
      id: "grantee-1",
      status: "ACTIVE",
      school: "King's College of the Philippines",
      yearLevel: "2nd Year",
      dateEnrolled: new Date("2025-08-01T00:00:00.000Z"),
      user: {
        fullName: "JANE DOE",
        email: "demo-youth-1234@demo.skonnect.invalid",
        phoneNumber: "555-0101",
        role: "GRANTEE",
        skeapApplications: [{ currentCourse: "BS Computer Science", contactNumber: "555-0102" }],
      },
    }]);
    mocks.userFindMany.mockResolvedValue([]);

    const dataset = await buildReportDataset("active_scholars", {});

    expect(dataset.columns.map(({ header }) => header)).toEqual([
      "Name",
      "Email",
      "Contact No",
      "School",
      "Course",
      "Year Level",
      "Status",
      "Enrolled At",
    ]);
    expect(dataset.columns.find(({ header }) => header === "Email")?.width).toBeGreaterThanOrEqual(36);
    expect(dataset.rows[0]).toMatchObject({
      fullName: "Jane Doe",
      email: "demo-youth-1234@demo.skonnect.invalid",
      contactNumber: "555-0102",
      course: "BS Computer Science",
    });
    expect(dataset.rows[0]).not.toHaveProperty("generalAverage");
    expect(dataset.rows[0]).not.toHaveProperty("graduatedAt");
    expect(dataset.rows[0]).not.toHaveProperty("retentionExpiresAt");
  });

  it("adds semester-specific payout budget and balance metrics", async () => {
    const semester = "2026-2027 First Semester";
    mocks.semesterFindFirst.mockResolvedValue({ id: "semester-1", name: semester });
    mocks.budgetFindUnique.mockResolvedValue({ totalBudget: 50_000 });
    mocks.accountingPayoutAggregate.mockImplementation(({ where }) =>
      Promise.resolve({
        _sum: {
          amount: where.status === "CONFIRMED" ? 35_000 : 0,
        },
      }),
    );
    mocks.accountingPayoutCount.mockImplementation(({ where }) =>
      Promise.resolve(where.status === "CONFIRMED" ? 7 : 0),
    );
    mocks.granteeFindMany.mockResolvedValue(Array.from({ length: 7 }, (_, index) => ({
      id: `grantee-${index + 1}`,
      userId: `user-${index + 1}`,
      entryAcademicYear: "2026-2027",
      entrySemester: "First Semester",
      dateEnrolled: new Date(),
      user: {
        fullName: `Scholar ${index + 1}`,
        kkProfile: null,
      },
      submissions: [],
      payout: {
        amount: 5_000,
        status: "CONFIRMED",
        semester,
        disbursedAt: new Date(),
        claimedAt: new Date(),
      },
    })));

    const dataset = await buildReportDataset("cash_disbursement_receipts", { semester });

    expect(dataset).toMatchObject({
      totalRecipients: 7,
      allocatedBudget: 50_000,
      totalDisbursed: 35_000,
      fundLeft: 15_000,
    });
    expect(dataset.summaryMetrics).toEqual([
      {
        id: "total-recipients",
        label: "Total Recipients",
        value: 7,
        subtitle: "Recipients with confirmed payouts",
      },
      {
        id: "allocated-budget",
        label: "Allocated Budget",
        value: "₱50,000.00",
        subtitle: "Current semester budget",
      },
      {
        id: "total-disbursed",
        label: "Total Disbursed",
        value: "₱35,000.00",
        subtitle: "Confirmed payout amount",
      },
      {
        id: "fund-left",
        label: "Fund Left",
        value: "₱15,000.00",
        subtitle: "Remaining from the allocated budget",
        tone: "teal",
      },
    ]);
    expect(dataset.rows).toHaveLength(7);
    expect(dataset.rows[0].total).toBe(5_000);
    expect(
      dataset.columns
        .filter(({ key }) =>
          ["incentiveA", "incentiveB", "incentiveC", "total", "netAmountDue"].includes(key)
        )
        .map(({ key, numFmt }) => [key, numFmt]),
    ).toEqual([
      ["incentiveA", '"₱"#,##0.00'],
      ["incentiveB", '"₱"#,##0.00'],
      ["incentiveC", '"₱"#,##0.00'],
      ["total", '"₱"#,##0.00'],
      ["netAmountDue", '"₱"#,##0.00'],
    ]);
    const payoutReportQuery = mocks.granteeFindMany.mock.calls
      .find(([query]) => query.where.payout !== undefined)?.[0];
    expect(payoutReportQuery?.where.payout.is.semester).toEqual({
      equals: semester,
      mode: "insensitive",
    });
    expect(mocks.budgetFindUnique).toHaveBeenCalledWith({
      where: { key: "semester_budget:semester-1" },
      select: { totalBudget: true },
    });
  });

  it("calculates unclaimed, claimed, and remaining budget for the selected semester", async () => {
    const semester = "2026-2027 First Semester";
    mocks.semesterFindFirst.mockResolvedValue({ id: "semester-1", name: semester });
    mocks.budgetFindUnique.mockResolvedValue({ totalBudget: 50_000 });
    mocks.accountingPayoutAggregate.mockImplementation(({ where }) =>
      Promise.resolve({
        _sum: {
          amount: where.status === "CONFIRMED" ? 20_000 : 15_000,
        },
      }),
    );
    mocks.accountingPayoutCount.mockImplementation(({ where }) =>
      Promise.resolve(where.status === "CONFIRMED" ? 4 : 3),
    );
    const makeScholar = ({
      id,
      firstName,
      lastName,
      status,
      payout,
    }: {
      id: string;
      firstName: string;
      lastName: string;
      status: string;
      payout: { amount: number; status: string; semester: string } | null;
    }) => ({
      id: `grantee-${id}`,
      userId: `user-${id}`,
      entryAcademicYear: "2026-2027",
      entrySemester: "First Semester",
      dateEnrolled: new Date(),
      user: {
        fullName: `${firstName} ${lastName}`,
        kkProfile: { firstName, middleName: null, lastName },
      },
      submissions: [{ semester, status, submittedAt: new Date() }],
      payout,
    });
    mocks.granteeFindMany.mockResolvedValue([
      makeScholar({
        id: "yap",
        firstName: "Ana",
        lastName: "Yap",
        status: "APPROVED",
        payout: null,
      }),
      makeScholar({
        id: "bautista",
        firstName: "Bea",
        lastName: "Bautista",
        status: "APPROVED",
        payout: { amount: 0, status: "PENDING", semester },
      }),
      makeScholar({
        id: "cruz",
        firstName: "Carol",
        lastName: "Cruz",
        status: "APPROVED",
        payout: { amount: 7_000, status: "DISBURSED_UNCONFIRMED", semester },
      }),
      makeScholar({
        id: "acosta",
        firstName: "Aldrin",
        lastName: "Acosta",
        status: "DRAFT",
        payout: null,
      }),
      makeScholar({
        id: "dizon",
        firstName: "Dina",
        lastName: "Dizon",
        status: "APPROVED",
        payout: { amount: 5_000, status: "CONFIRMED", semester },
      }),
    ]);

    const dataset = await buildReportDataset("unclaimed_allowances", { semester });

    expect(dataset).toMatchObject({
      unclaimedCount: 3,
      totalUnclaimedAmount: 17_000,
      allocatedBudget: 50_000,
      fundLeft: 30_000,
    });
    expect(dataset.summaryMetrics).toEqual([
      {
        id: "unclaimed-scholars",
        label: "Unclaimed Scholars",
        value: 3,
        subtitle: "Scholars with unclaimed payouts",
      },
      {
        id: "allocated-budget",
        label: "Allocated Budget",
        value: "₱50,000.00",
        subtitle: "Current semester budget",
      },
      {
        id: "total-unclaimed",
        label: "Total Unclaimed Amount",
        value: "₱17,000.00",
        subtitle: "Amount awaiting claim",
      },
      {
        id: "fund-left",
        label: "Fund Left",
        value: "₱30,000.00",
        subtitle: "Remaining from the allocated budget",
        tone: "teal",
      },
    ]);
    expect(dataset.rows).toHaveLength(3);
    expect(dataset.rows.map(({ name }) => name)).toEqual([
      "BAUTISTA, BEA",
      "CRUZ, CAROL",
      "YAP, ANA",
    ]);
    expect(dataset.rows.map(({ total }) => total)).toEqual([5_000, 7_000, 5_000]);
    expect(dataset.grandTotalRow?.total).toBe(17_000);
    expect(mocks.accountingPayoutCount).toHaveBeenCalledTimes(1);
    expect(mocks.accountingPayoutAggregate).toHaveBeenCalledTimes(1);
  });
});
