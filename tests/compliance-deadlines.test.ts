import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findSchedules: vi.fn(),
  findGrantees: vi.fn(),
  updateGrantee: vi.fn(),
  findNotification: vi.fn(),
  findNotificationBySource: vi.fn(),
  createNotifications: vi.fn(),
  updateNotifications: vi.fn(),
  notifications: [] as Array<Record<string, unknown>>,
  getSemester: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    academicTermSchedule: { findMany: mocks.findSchedules },
    grantee: {
      findMany: mocks.findGrantees,
      updateMany: mocks.updateGrantee,
    },
    notification: {
      findFirst: mocks.findNotification,
      findUnique: mocks.findNotificationBySource,
      createMany: mocks.createNotifications,
      updateMany: mocks.updateNotifications,
    },
  },
}));

vi.mock("@/lib/skeap-compliance-probation", () => ({
  getSkeapComplianceSemester: mocks.getSemester,
}));

import { syncComplianceDeadlines } from "@/lib/compliance-deadlines";

describe("syncComplianceDeadlines", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T00:00:00.000Z"));
    mocks.findSchedules.mockResolvedValue([
      {
        id: "schedule-1",
        semester: "2026 Fall",
        opensAt: new Date("2026-08-01T00:00:00.000Z"),
        closesAt: new Date("2026-11-30T15:59:59.000Z"),
      },
    ]);
    mocks.getSemester.mockReturnValue("2026 Fall");
    mocks.findGrantees.mockResolvedValue([
      grantee("grantee-1"),
      grantee("grantee-2"),
    ]);
    mocks.updateGrantee.mockResolvedValue({ count: 1 });
    mocks.updateNotifications.mockResolvedValue({ count: 1 });
    mocks.notifications = [];
    mocks.findNotification.mockImplementation(async ({ where }) => {
      return mocks.notifications.find((notification) => {
        if (notification.userId !== where.userId) return false;
        if (where.message && notification.message === where.message) return true;
        return where.OR?.some((condition: { message?: string | { contains: string } }) => {
          if (typeof condition.message === "string") {
            return notification.message === condition.message;
          }
          return (
            typeof condition.message === "object" &&
            typeof notification.message === "string" &&
            notification.message.includes(condition.message.contains)
          );
        });
      }) ?? null;
    });
    mocks.findNotificationBySource.mockImplementation(async ({ where }) =>
      mocks.notifications.find((notification) =>
        where.dedupeKey
          ? notification.dedupeKey === where.dedupeKey
          : notification.userId === where.userId_sourceKey.userId &&
            notification.sourceKey === where.userId_sourceKey.sourceKey,
      ) ?? null,
    );
    mocks.createNotifications.mockImplementation(async ({ data }) => {
      let count = 0;
      for (const create of data) {
        const existing = mocks.notifications.find(
          (notification) =>
            notification.userId === create.userId &&
            notification.sourceKey === create.sourceKey,
        );
        if (!existing) {
          mocks.notifications.push({
            id: `notification-${mocks.notifications.length + 1}`,
            ...create,
          });
          count += 1;
        }
      }
      return { count };
    });
  });

  it("creates only one final notice per user and semester, including on repeated runs", async () => {
    const firstRun = await syncComplianceDeadlines();
    const secondRun = await syncComplianceDeadlines();

    expect(firstRun.expiredProcessed).toBe(1);
    expect(secondRun.expiredProcessed).toBe(0);
    expect(mocks.notifications).toHaveLength(1);
    expect(mocks.notifications[0].message).toContain("for 2026 Fall passed on");
  });

  it("uses the live schedule deadline instead of a stale persisted November deadline", async () => {
    mocks.findSchedules.mockResolvedValue([
      {
        id: "schedule-1",
        semester: "2026 Fall",
        opensAt: new Date("2026-08-01T00:00:00.000Z"),
        closesAt: new Date("2026-12-17T09:18:00.000Z"),
      },
    ]);

    const result = await syncComplianceDeadlines();

    expect(result.expiredProcessed).toBe(0);
    expect(result.warningsSent).toBe(1);
    expect(mocks.notifications).toHaveLength(1);
    expect(mocks.notifications[0].message).toContain("Due December 17, 2026, 5:18 PM PHT");
  });
});

function grantee(id: string) {
  return {
    id,
    userId: "user-1",
    complianceDeadlineAt: new Date("2026-11-24T15:59:00.000Z"),
    complianceDeadlineSemester: "2026 Fall",
    submissions: [
      {
        status: "AWAITING_PHYSICAL_CTC",
        coeFileUrl: "coe.pdf",
        gradeFileUrl: "grades.pdf",
        submittedAt: new Date("2026-11-01T00:00:00.000Z"),
        reviewedAt: new Date("2026-11-02T00:00:00.000Z"),
      },
    ],
  };
}
