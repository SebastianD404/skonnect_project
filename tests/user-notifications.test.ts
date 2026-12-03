import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  findMany: vi.fn(),
  createMany: vi.fn(),
  create: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    notification: {
      findFirst: mocks.findFirst,
      findUnique: mocks.findUnique,
      findMany: mocks.findMany,
      createMany: mocks.createMany,
      create: mocks.create,
    },
  },
}));

import {
  countUnreadUserNotifications,
  createUserNotification,
} from "@/lib/user-notifications";

describe("user notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findFirst.mockResolvedValue(null);
    mocks.findUnique.mockResolvedValue(null);
    mocks.findMany.mockResolvedValue([]);
    mocks.createMany.mockResolvedValue({ count: 1 });
    mocks.create.mockResolvedValue({ id: "notification-1" });
  });

  it("returns an identical notification regardless of its age", async () => {
    const existing = { id: "existing", message: "Approval\nYour application passed." };
    mocks.findFirst.mockResolvedValue(existing);

    await expect(createUserNotification({
      userId: "user-1",
      title: "Approval",
      message: "Your application passed.",
    })).resolves.toBe(existing);

    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        message: "Approval\nYour application passed.",
      },
    });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("reuses a notification with the same reference even when it is older", async () => {
    const existing = { id: "existing" };
    mocks.findUnique.mockResolvedValue(existing);

    await expect(createUserNotification({
      userId: "user-1",
      title: "Approval",
      message: "Your application passed.",
      referenceId: "message:message-1",
    })).resolves.toBe(existing);

    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: {
        userId_sourceKey: {
          userId: "user-1",
          sourceKey: "message:message-1",
        },
      },
    });
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });

  it("reports a reference collision with a different notification title", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "existing",
      message: "Earlier title\nExisting content.",
    });

    await expect(createUserNotification({
      userId: "user-1",
      title: "New title",
      message: "New content.",
      referenceId: "message:message-1",
    })).rejects.toThrow("Notification reference already exists with a different title.");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("uses conflict-safe insertion for a new reference-backed notification", async () => {
    const created = { id: "notification-1", message: "Approval\nNotice." };
    mocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(created);

    await createUserNotification({
      userId: "user-1",
      title: "Approval",
      message: "Notice.",
      referenceId: "approval:application-1",
    });

    expect(mocks.createMany).toHaveBeenCalledWith({
      data: [{
        userId: "user-1",
        sourceKey: "approval:application-1",
        message: "Approval\nNotice.",
        isRead: false,
        readAt: null,
      }],
      skipDuplicates: true,
    });
  });

  it("loads the existing record after a concurrent reference-key collision", async () => {
    const existing = { id: "existing", message: "Approval\nNotice." };
    mocks.createMany.mockResolvedValue({ count: 0 });
    mocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existing);

    await expect(createUserNotification({
      userId: "user-1",
      title: "Approval",
      message: "Notice.",
      referenceId: "approval:application-1",
    })).resolves.toBe(existing);
  });

  it("persists a deterministic dedupe key and reuses it on later calls", async () => {
    const created = {
      id: "notification-1",
      dedupeKey: "ctc-deadline:user-1:schedule-1:2026-12-17T09:18:00.000Z",
      message: "Deadline\nDue December 17.",
    };
    mocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(created);

    await expect(createUserNotification({
      userId: "user-1",
      title: "Deadline",
      message: "Due December 17.",
      dedupeKey: created.dedupeKey,
    })).resolves.toBe(created);

    expect(mocks.createMany).toHaveBeenCalledWith({
      data: [{
        userId: "user-1",
        sourceKey: expect.stringMatching(/^notification:/),
        dedupeKey: created.dedupeKey,
        message: "Deadline\nDue December 17.",
        isRead: false,
        readAt: null,
      }],
      skipDuplicates: true,
    });
  });

  it("recovers a dedupe-key unique conflict by returning the persisted notification", async () => {
    const existing = {
      id: "notification-existing",
      dedupeKey: "ctc-deadline:user-1:schedule-1:deadline",
      message: "Deadline\nDue December 17.",
    };
    mocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existing);
    mocks.createMany.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Duplicate key", {
        code: "P2002",
        clientVersion: "test",
      }),
    );

    await expect(createUserNotification({
      userId: "user-1",
      title: "Deadline",
      message: "Due December 17.",
      dedupeKey: existing.dedupeKey,
    })).resolves.toBe(existing);
  });

  it("deduplicates unread rows with identical text created in the same minute", async () => {
    mocks.findMany.mockResolvedValue([
      {
        sourceKey: "message:1",
        message: "Approval\nYour application passed.",
        createdAt: new Date("2026-12-01T10:00:10.000Z"),
      },
      {
        sourceKey: "message:2",
        message: "Approval\nYour application passed.",
        createdAt: new Date("2026-12-01T10:00:50.000Z"),
      },
      {
        sourceKey: "message:3",
        message: "Another notice\nDifferent content.",
        createdAt: new Date("2026-12-01T10:00:20.000Z"),
      },
    ]);

    await expect(countUnreadUserNotifications("user-1")).resolves.toBe(2);
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: "user-1",
        OR: [{ isRead: false }, { readAt: null }],
      },
    }));
  });
});
