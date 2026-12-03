export type NotificationDedupeItem = {
  id: string;
  title: string;
  message: string;
  createdAt?: Date | string;
  isRead?: boolean;
  readAt?: string;
};

export function splitNotificationText(text: string) {
  const [firstLine = "", ...remainingLines] = text.split(/\r?\n/);
  if (remainingLines.length > 0) {
    return {
      title: firstLine.trim() || "Notification",
      message: remainingLines.join("\n").trim(),
    };
  }

  const separator = firstLine.indexOf(": ");
  if (separator > 0) {
    return {
      title: firstLine.slice(0, separator).trim(),
      message: firstLine.slice(separator + 2).trim(),
    };
  }
  return { title: "Notification", message: text };
}

function normalizeContent(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function getMinuteBucket(createdAt?: Date | string) {
  if (!createdAt) return "unknown";
  const timestamp = new Date(createdAt).getTime();
  return Number.isFinite(timestamp) ? String(Math.floor(timestamp / 60_000)) : "unknown";
}

function mergeDuplicate<T extends NotificationDedupeItem>(existing: T, duplicate: T): T {
  const isRead = existing.isRead === false || duplicate.isRead === false
    ? false
    : existing.isRead ?? duplicate.isRead;
  const preferred = existing.isRead === false
    ? existing
    : duplicate.isRead === false
      ? duplicate
      : existing;
  return {
    ...preferred,
    ...(isRead === undefined ? {} : { isRead }),
    ...(isRead === false ? { readAt: undefined } : {}),
  };
}

export function deduplicateNotificationItems<T extends NotificationDedupeItem>(
  items: T[],
  options: { acrossTime?: boolean } = {},
) {
  const uniqueIds = new Map<string, T>();
  for (const item of items) {
    const existing = uniqueIds.get(item.id);
    uniqueIds.set(item.id, existing ? mergeDuplicate(existing, item) : item);
  }

  const uniqueContent = new Map<string, T>();
  for (const item of uniqueIds.values()) {
    const identityParts = [
      normalizeContent(item.title),
      normalizeContent(item.message),
    ];
    if (!options.acrossTime) identityParts.push(getMinuteBucket(item.createdAt));
    const identity = identityParts.join("\0");
    const existing = uniqueContent.get(identity);
    uniqueContent.set(identity, existing ? mergeDuplicate(existing, item) : item);
  }

  return [...uniqueContent.values()];
}
