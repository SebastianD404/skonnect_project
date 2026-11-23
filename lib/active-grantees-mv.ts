import "server-only";

import { prisma } from "@/lib/prisma";

let refreshInFlight: Promise<void> | null = null;

function isUnpopulatedMaterializedViewError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /concurrently cannot be used when the materialized view is not populated|materialized view .* has not been populated/i.test(
    message,
  );
}

async function refresh() {
  try {
    await prisma.$executeRawUnsafe(
      "REFRESH MATERIALIZED VIEW CONCURRENTLY active_grantees_mv",
    );
  } catch (error) {
    if (!isUnpopulatedMaterializedViewError(error)) {
      throw error;
    }

    await prisma.$executeRawUnsafe(
      "REFRESH MATERIALIZED VIEW active_grantees_mv",
    );
  }
}

export function refreshActiveGranteesMV(): Promise<void> {
  if (refreshInFlight) return refreshInFlight;

  const pending = refresh();
  refreshInFlight = pending;
  void pending.then(
    () => {
      if (refreshInFlight === pending) refreshInFlight = null;
    },
    () => {
      if (refreshInFlight === pending) refreshInFlight = null;
    },
  );
  return pending;
}
