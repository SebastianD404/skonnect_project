import { describe, expect, it } from "vitest";
import { deduplicateNotificationItems } from "@/lib/notification-dedupe";

describe("notification item deduplication", () => {
  const items = [
    {
      id: "notification-1",
      title: "Deadline",
      message: "Submit your requirements.",
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
      isRead: true,
    },
    {
      id: "notification-2",
      title: "Deadline",
      message: "Submit your requirements.",
      createdAt: new Date("2026-12-03T10:00:00.000Z"),
      isRead: false,
    },
  ];

  it("collapses identical content across time for notification feeds", () => {
    const result = deduplicateNotificationItems(items, { acrossTime: true });

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("notification-2");
    expect(result[0].isRead).toBe(false);
  });

  it("keeps historical identical alerts separate when counting unread rows", () => {
    expect(deduplicateNotificationItems(items)).toHaveLength(2);
  });
});
