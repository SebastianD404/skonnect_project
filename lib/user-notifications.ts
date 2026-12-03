import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { Prisma as PrismaTypes } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  deduplicateNotificationItems,
  splitNotificationText,
} from "@/lib/notification-dedupe";

type NotificationClient = Pick<PrismaTypes.TransactionClient, "notification">;

type CreateUserNotificationParams = {
  userId: string;
  title: string;
  message: string;
  referenceId?: string;
  dedupeKey?: string;
  client?: NotificationClient;
  now?: Date;
};

function assertNotificationTitle(notification: { message: string | null }, title: string) {
  if (
    notification.message &&
    splitNotificationText(notification.message).title !== title
  ) {
    throw new Error("Notification reference already exists with a different title.");
  }
}

function isUniqueConstraintError(error: unknown): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function createUserNotification({
  userId,
  title,
  message,
  referenceId,
  dedupeKey,
  client = prisma,
}: CreateUserNotificationParams) {
  const notificationMessage = `${title}\n${message}`;
  if (dedupeKey) {
    const deduplicatedNotification = await client.notification.findUnique({
      where: { dedupeKey },
    });
    if (deduplicatedNotification) {
      assertNotificationTitle(deduplicatedNotification, title);
      return deduplicatedNotification;
    }
  }

  if (referenceId) {
    const referencedNotification = await client.notification.findUnique({
      where: { userId_sourceKey: { userId, sourceKey: referenceId } },
    });
    if (referencedNotification) {
      assertNotificationTitle(referencedNotification, title);
      return referencedNotification;
    }
  }

  const identicalNotification = await client.notification.findFirst({
    where: { userId, message: notificationMessage },
  });
  if (identicalNotification) return identicalNotification;

  const data = {
    userId,
    sourceKey: referenceId || `notification:${randomUUID()}`,
    ...(dedupeKey ? { dedupeKey } : {}),
    message: notificationMessage,
    isRead: false,
    readAt: null,
  };

  if (!referenceId && !dedupeKey) {
    return client.notification.create({ data });
  }

  try {
    await client.notification.createMany({ data: [data], skipDuplicates: true });
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    const conflictingNotification = dedupeKey
      ? await client.notification.findUnique({ where: { dedupeKey } })
      : referenceId
        ? await client.notification.findUnique({
            where: { userId_sourceKey: { userId, sourceKey: referenceId } },
          })
        : null;
    if (conflictingNotification) {
      assertNotificationTitle(conflictingNotification, title);
      return conflictingNotification;
    }
    throw error;
  }

  const notification = dedupeKey
    ? await client.notification.findUnique({ where: { dedupeKey } })
    : referenceId
      ? await client.notification.findUnique({
          where: { userId_sourceKey: { userId, sourceKey: referenceId } },
        })
      : null;
  if (!notification) {
    throw new Error("Notification insert conflicted but the existing record could not be loaded.");
  }
  assertNotificationTitle(notification, title);
  return notification;
}

export async function countUnreadUserNotifications(userId: string, client: NotificationClient = prisma) {
  const unreadNotifications = await client.notification.findMany({
    where: {
      userId,
      OR: [{ isRead: false }, { readAt: null }],
    },
    select: {
      sourceKey: true,
      message: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const items = unreadNotifications.map((notification) => {
    const text = notification.message
      ? splitNotificationText(notification.message)
      : { title: notification.sourceKey, message: "" };
    return {
      id: notification.sourceKey,
      ...text,
      createdAt: notification.createdAt,
      isRead: false,
    };
  });
  return deduplicateNotificationItems(items).length;
}
