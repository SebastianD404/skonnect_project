import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ReminderMocks = {
  mockReminderLogCreate: ReturnType<typeof vi.fn>;
  mockReminderLogFindFirst: ReturnType<typeof vi.fn>;
  mockCreateUserNotification: ReturnType<typeof vi.fn>;
  mockUserFindMany: ReturnType<typeof vi.fn>;
  mockReminderSettingFindUnique: ReturnType<typeof vi.fn>;
  mockAcademicTermScheduleFindMany: ReturnType<typeof vi.fn>;
  mockCreateGmailTransporter: ReturnType<typeof vi.fn>;
  mockSendTransactionalEmail: ReturnType<typeof vi.fn>;
  mockNotifyGranteesToUploadRequirements: ReturnType<typeof vi.fn>;
};

vi.mock("../lib/prisma", () => {
  const mocks: ReminderMocks = {
    mockReminderLogCreate: vi.fn(),
    mockReminderLogFindFirst: vi.fn(),
    mockCreateUserNotification: vi.fn(),
    mockUserFindMany: vi.fn(),
    mockReminderSettingFindUnique: vi.fn(),
    mockAcademicTermScheduleFindMany: vi.fn(),
    mockCreateGmailTransporter: vi.fn(),
    mockSendTransactionalEmail: vi.fn(),
    mockNotifyGranteesToUploadRequirements: vi.fn(),
  };
  (globalThis as typeof globalThis & { __TEST_PRISMA_MOCKS?: ReminderMocks }).__TEST_PRISMA_MOCKS = mocks;

  return {
    prisma: {
      reminderLog: {
        create: mocks.mockReminderLogCreate,
        findFirst: mocks.mockReminderLogFindFirst,
      },
      user: { findMany: mocks.mockUserFindMany },
      reminderSetting: { findUnique: mocks.mockReminderSettingFindUnique },
      messageTemplate: { findUnique: vi.fn().mockResolvedValue(null) },
      academicTermSchedule: { findMany: mocks.mockAcademicTermScheduleFindMany },
    },
  };
});

vi.mock("../lib/user-notifications", () => {
  const mocks = (globalThis as typeof globalThis & { __TEST_PRISMA_MOCKS: ReminderMocks }).__TEST_PRISMA_MOCKS;
  return { createUserNotification: mocks.mockCreateUserNotification };
});

vi.mock("../lib/broadcast-email", () => {
  const mocks = (globalThis as typeof globalThis & { __TEST_PRISMA_MOCKS: ReminderMocks }).__TEST_PRISMA_MOCKS;
  return {
    createGmailTransporter: mocks.mockCreateGmailTransporter,
    sendTransactionalEmail: mocks.mockSendTransactionalEmail,
  };
});

vi.mock("../lib/grantee-notifications", () => {
  const mocks = (globalThis as typeof globalThis & { __TEST_PRISMA_MOCKS: ReminderMocks }).__TEST_PRISMA_MOCKS;
  return {
    notifyGranteesToUploadRequirements: mocks.mockNotifyGranteesToUploadRequirements,
  };
});

import {
  loadReminderSettings,
  processSkeapReminders,
  runGranteeUploadRequirementReminders,
} from "../lib/deadline-reminder-runner";

const mocks = (globalThis as typeof globalThis & { __TEST_PRISMA_MOCKS: ReminderMocks }).__TEST_PRISMA_MOCKS;
const {
  mockReminderLogCreate,
  mockReminderLogFindFirst,
  mockCreateUserNotification,
  mockUserFindMany,
  mockReminderSettingFindUnique,
  mockAcademicTermScheduleFindMany,
  mockCreateGmailTransporter,
  mockSendTransactionalEmail,
  mockNotifyGranteesToUploadRequirements,
} = mocks;

beforeEach(() => {
  vi.clearAllMocks();
  mockReminderLogFindFirst.mockResolvedValue(null);
  mockCreateUserNotification.mockResolvedValue({ id: "notification-1" });
  mockReminderLogCreate.mockImplementation(({ data }: { data: { channel: string } }) =>
    Promise.resolve({ id: `log-${data.channel}` })
  );
  mockCreateGmailTransporter.mockReturnValue({});
  mockSendTransactionalEmail.mockResolvedValue({ messageId: "mail-1" });
  mockNotifyGranteesToUploadRequirements.mockResolvedValue({
    notified: 1,
    emailSent: 1,
    skipped: 0,
    errors: [],
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

const activeSchedule = {
  id: "schedule-1",
  semester: "2026-2027 First Semester",
  opensAt: new Date("2026-06-01T00:00:00.000Z"),
  closesAt: new Date("2026-07-31T00:00:00.000Z"),
};
const activeGrantee = {
  id: "user-1",
  email: "test@example.com",
  emailNotifications: true,
  grantee: { id: "g1" },
};

describe("send-reminders scheduler", () => {
  it("uses the admin UI defaults when no reminder settings exist", async () => {
    mockReminderSettingFindUnique.mockResolvedValueOnce(null);

    await expect(loadReminderSettings()).resolves.toMatchObject({ skeapOffsets: [7, 3, 1] });
  });

  it("delivers email and idempotent in-app reminders for an active SKEAP grantee", async () => {
    mockAcademicTermScheduleFindMany.mockResolvedValueOnce([activeSchedule]);
    mockUserFindMany.mockResolvedValueOnce([activeGrantee]);

    const result = await processSkeapReminders({ skeapOffsets: [7] }, new Date("2026-07-24T00:00:00.000Z"));

    expect(result).toMatchObject({ dueOffsets: [7], emailSent: 1, emailFailed: 0, inAppCreated: 1 });
    expect(mockSendTransactionalEmail).toHaveBeenCalledWith(
      expect.any(Object),
      activeGrantee.email,
      expect.stringContaining("7 days"),
      expect.stringContaining("2026-07-31"),
      expect.any(String),
    );
    expect(mockReminderLogCreate).toHaveBeenCalledTimes(2);
    expect(mockCreateUserNotification).toHaveBeenCalledWith(expect.objectContaining({
      userId: activeGrantee.id,
      referenceId: "reminder:log-in-app",
      dedupeKey: `term-reminder:${activeGrantee.id}:${activeSchedule.id}:offset-7:${activeSchedule.closesAt.toISOString()}`,
    }));
  });

  it("retries the latest missed reminder before the deadline without sending stale offset copy", async () => {
    mockAcademicTermScheduleFindMany.mockResolvedValueOnce([activeSchedule]);
    mockUserFindMany.mockResolvedValueOnce([activeGrantee]);

    const result = await processSkeapReminders({ skeapOffsets: [7, 3, 1] }, new Date("2026-07-27T00:00:00.000Z"));

    expect(result.dueOffsets).toEqual([7]);
    expect(mockSendTransactionalEmail).toHaveBeenCalledWith(
      expect.any(Object),
      activeGrantee.email,
      expect.stringContaining("4 days"),
      expect.any(String),
      expect.any(String),
    );
  });

  it("does not send a reminder after the deadline", async () => {
    mockAcademicTermScheduleFindMany.mockResolvedValueOnce([activeSchedule]);

    const result = await processSkeapReminders({ skeapOffsets: [7] }, new Date("2026-08-01T00:00:00.000Z"));

    expect(result.dueOffsets).toEqual([]);
    expect(mockUserFindMany).not.toHaveBeenCalled();
  });

  it("dispatches one upload reminder during an active term within the configured deadline window", async () => {
    mockReminderSettingFindUnique.mockResolvedValueOnce(null);
    mockAcademicTermScheduleFindMany.mockResolvedValueOnce([activeSchedule]);

    await expect(
      runGranteeUploadRequirementReminders(new Date("2026-07-24T00:00:00.000Z")),
    ).resolves.toMatchObject({
      dueOffsets: [7],
      emailSent: 2,
      inAppCreated: 2,
    });
    expect(mockNotifyGranteesToUploadRequirements).toHaveBeenCalledWith({
      schoolYear: "2026-2027",
      semester: "First Semester",
      now: new Date("2026-07-24T00:00:00.000Z"),
      trigger: "SUBMISSION_OPEN",
    });
    expect(mockNotifyGranteesToUploadRequirements).toHaveBeenCalledWith({
      schoolYear: "2026-2027",
      semester: "First Semester",
      deadline: activeSchedule.closesAt,
      reminderOffsetDays: [7],
      now: new Date("2026-07-24T00:00:00.000Z"),
      trigger: "DEADLINE_REMINDER",
    });

  });

  it("sends the submission-open notice as soon as a window opens even when reminders are disabled", async () => {
    mockReminderSettingFindUnique.mockResolvedValueOnce({ active: false, offsets: [] });
    mockAcademicTermScheduleFindMany.mockResolvedValueOnce([activeSchedule]);

    await expect(
      runGranteeUploadRequirementReminders(activeSchedule.opensAt),
    ).resolves.toMatchObject({ dueOffsets: [], inAppCreated: 1 });
    expect(mockNotifyGranteesToUploadRequirements).toHaveBeenCalledOnce();
    expect(mockNotifyGranteesToUploadRequirements).toHaveBeenCalledWith({
      schoolYear: "2026-2027",
      semester: "First Semester",
      now: activeSchedule.opensAt,
      trigger: "SUBMISSION_OPEN",
    });
  });

  it("does not dispatch upload reminders before a term opens", async () => {
    mockReminderSettingFindUnique.mockResolvedValueOnce(null);
    mockAcademicTermScheduleFindMany.mockResolvedValueOnce([
      {
        ...activeSchedule,
        opensAt: new Date("2026-07-25T00:00:00.000Z"),
      },
    ]);

    await expect(
      runGranteeUploadRequirementReminders(new Date("2026-07-24T00:00:00.000Z")),
    ).resolves.toMatchObject({ dueOffsets: [], inAppCreated: 0 });
    expect(mockNotifyGranteesToUploadRequirements).not.toHaveBeenCalled();
  });
});
