export function getAvatarUrl(source: string | null | undefined): string | null {
  const value = source?.trim();
  if (!value) return null;
  if (value.startsWith("/") || /^https?:\/\//i.test(value)) return value;
  return `/api/avatar?path=${encodeURIComponent(value)}`;
}

export function getAvatarSessionStorageKey(userId: string): string {
  return `skonnect-avatar:${userId}`;
}
