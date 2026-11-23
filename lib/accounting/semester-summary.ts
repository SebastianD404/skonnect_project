import { AccountingPayoutStatus, GranteeStatus, Role, SubmissionStatus } from "@prisma/client";
import {
  accountingTermForDate,
  accountingTermsMatch,
  compareAccountingTerms,
  getAccountingTermOptions,
  normalizeAccountingTerm,
  normalizeAccountingTermParts,
} from "@/lib/accounting-term";
import { getAccountingSubmissionState } from "@/lib/accounting-submission";
import { formatPayrollGranteeName } from "@/lib/accounting-payroll";
import { prisma } from "@/lib/prisma";
import { getSkeapGrantAmount } from "@/lib/skeap-payout";

export type SemesterAccountingSummary = {
  semester: string;
  semesterId: string | null;
  allocatedBudget: number | null;
  disbursedCount: number;
  totalDisbursed: number;
  unclaimedCount: number;
  totalUnclaimed: number;
  fundLeft: number | null;
};

export type UnclaimedAccountingScholar = {
  granteeId: string;
  name: string;
  lastName: string;
  amount: number;
};

export type SemesterAccountingSnapshot = {
  summary: SemesterAccountingSummary;
  unclaimedScholars: UnclaimedAccountingScholar[];
};

export async function getSemesterAccountingSnapshot(
  semesterIdOrName?: string,
): Promise<SemesterAccountingSnapshot> {
  const schedules = await prisma.academicTermSchedule.findMany({
    orderBy: { opensAt: "desc" },
    select: { semester: true, opensAt: true, closesAt: true },
  });
  const requestedSemester = semesterIdOrName?.trim();
  let semesterRecord = requestedSemester
    ? await prisma.semester.findUnique({
        where: { id: requestedSemester },
        select: { id: true, name: true },
      })
    : null;

  if (requestedSemester && !semesterRecord) {
    semesterRecord = await prisma.semester.findFirst({
      where: { name: { equals: requestedSemester.replace(/\s*\(current\)$/i, "").trim(), mode: "insensitive" } },
      select: { id: true, name: true },
    });
  }

  let semesterName = semesterRecord?.name;
  if (!semesterName && requestedSemester) {
    semesterName = normalizeAccountingTerm(requestedSemester);
  } else if (!semesterName) {
    const termOptions = getAccountingTermOptions(schedules);
    semesterName = termOptions.find((term) => term.isCurrent)?.name ?? termOptions[0]?.name;
  }

  if (!semesterName) {
    throw new Error("No active accounting semester is available.");
  }

  if (!semesterRecord) {
    semesterRecord = await prisma.semester.findFirst({
      where: { name: { equals: semesterName, mode: "insensitive" } },
      select: { id: true, name: true },
    });
    semesterName = semesterRecord?.name ?? semesterName;
  }

  const semester = normalizeAccountingTerm(semesterName);
  const budgetKey = `semester_budget:${semesterRecord?.id ?? semesterName}`;
  const payoutGranteeFilter = {
    grantee: {
      is: {
        status: { in: [GranteeStatus.ACTIVE, GranteeStatus.PROBATIONARY] },
        user: { is: { isActive: true, role: Role.GRANTEE } },
      },
    },
  };
  const semesterPayoutFilter = {
    ...payoutGranteeFilter,
    semester: { equals: semester, mode: "insensitive" as const },
  };

  const [budgetRecord, disbursedCount, disbursedAggregate, grantees] = await Promise.all([
    prisma.adminSettings.findUnique({
      where: { key: budgetKey },
      select: { totalBudget: true },
    }),
    prisma.accountingPayout.count({
      where: {
        ...semesterPayoutFilter,
        status: AccountingPayoutStatus.CONFIRMED,
      },
    }),
    prisma.accountingPayout.aggregate({
      where: {
        ...semesterPayoutFilter,
        status: AccountingPayoutStatus.CONFIRMED,
      },
      _sum: { amount: true },
    }),
    prisma.grantee.findMany({
      where: {
        status: { in: [GranteeStatus.ACTIVE, GranteeStatus.PROBATIONARY] },
        user: { is: { isActive: true, role: Role.GRANTEE } },
      },
      select: {
        id: true,
        userId: true,
        entryAcademicYear: true,
        entrySemester: true,
        dateEnrolled: true,
        user: {
          select: {
            fullName: true,
            kkProfile: { select: { lastName: true, firstName: true, middleName: true } },
          },
        },
        submissions: {
          orderBy: { submittedAt: "desc" },
          select: { semester: true, status: true, submittedAt: true },
        },
        payout: {
          select: { amount: true, status: true, semester: true },
        },
      },
    }),
  ]);

  const approvedApplications = grantees.length > 0
    ? await prisma.skeapApplication.findMany({
        where: {
          userId: { in: grantees.map((grantee) => grantee.userId) },
          status: SubmissionStatus.APPROVED,
        },
        select: { userId: true, submittedAt: true },
      })
    : [];
  const approvedApplicationsByUser = new Map<string, Date[]>();
  for (const application of approvedApplications) {
    const applications = approvedApplicationsByUser.get(application.userId) ?? [];
    applications.push(application.submittedAt);
    approvedApplicationsByUser.set(application.userId, applications);
  }

  let configuredAmount: number | undefined;
  const unclaimedScholars = grantees.flatMap((grantee): UnclaimedAccountingScholar[] => {
    const entryTerm =
      normalizeAccountingTermParts(grantee.entryAcademicYear, grantee.entrySemester) ??
      accountingTermForDate(schedules, grantee.dateEnrolled);
    const termSubmissions = grantee.submissions.filter((submission) =>
      accountingTermsMatch(submission.semester, semester)
    );
    const payoutMatchesTerm =
      grantee.payout !== null &&
      accountingTermsMatch(grantee.payout.semester, semester);
    const payout = payoutMatchesTerm ? grantee.payout : null;
    const approvedApplicationMatchesTerm = (approvedApplicationsByUser.get(grantee.userId) ?? [])
      .some((submittedAt) => {
        const applicationTerm = accountingTermForDate(schedules, submittedAt);
        return accountingTermsMatch(applicationTerm, semester);
      });
    const hasTermRecord =
      termSubmissions.length > 0 || approvedApplicationMatchesTerm || payoutMatchesTerm;
    const entryTermOrder = compareAccountingTerms(entryTerm, semester);
    const entryTermIsOnOrBeforeSelected =
      accountingTermsMatch(entryTerm, semester) ||
      (entryTermOrder !== null && entryTermOrder < 0);

    if (!entryTermIsOnOrBeforeSelected && !hasTermRecord) return [];

    const submission = termSubmissions[0] ?? null;
    const submissionStatus = submission
      ? getAccountingSubmissionState(submission.status)
      : approvedApplicationMatchesTerm
        ? "Approved"
        : "Not submitted";
    if (submissionStatus !== "Approved" || payout?.status === AccountingPayoutStatus.CONFIRMED) {
      return [];
    }

    let amount = payout?.amount ?? 0;
    if (amount <= 0) {
      if (configuredAmount === undefined) configuredAmount = getSkeapGrantAmount();
      amount = configuredAmount;
    }
    return [{
      granteeId: grantee.id,
      name: formatPayrollGranteeName(grantee.user.kkProfile, grantee.user.fullName),
      lastName: grantee.user.kkProfile?.lastName.trim()
        || grantee.user.fullName.trim().split(/\s+/).slice(-1)[0]
        || "",
      amount,
    }];
  });
  unclaimedScholars.sort((left, right) =>
    left.lastName.localeCompare(right.lastName, "en", { sensitivity: "base" })
      || left.name.localeCompare(right.name, "en", { sensitivity: "base" })
  );

  const allocatedBudget = budgetRecord?.totalBudget ?? null;
  const totalDisbursed = disbursedAggregate._sum.amount ?? 0;
  const totalUnclaimed = unclaimedScholars.reduce((sum, scholar) => sum + scholar.amount, 0);

  return {
    summary: {
      semester,
      semesterId: semesterRecord?.id ?? null,
      allocatedBudget,
      disbursedCount,
      totalDisbursed,
      unclaimedCount: unclaimedScholars.length,
      totalUnclaimed,
      fundLeft: allocatedBudget === null ? null : allocatedBudget - totalDisbursed,
    },
    unclaimedScholars,
  };
}

export async function getSemesterAccountingSummary(
  semesterIdOrName?: string,
): Promise<SemesterAccountingSummary> {
  const { summary } = await getSemesterAccountingSnapshot(semesterIdOrName);
  return summary;
}
