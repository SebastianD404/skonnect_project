import { config } from "dotenv";

config({ path: [".env.local", ".env"] });

async function main() {
  const { prisma } = await import("@/lib/prisma");
  try {
    const notifications = await prisma.notification.findMany({
      where: { message: { not: null } },
      select: { id: true, userId: true, message: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });

    const seen = new Set<string>();
    const duplicateIds: string[] = [];
    for (const notification of notifications) {
      if (notification.message === null) continue;
      const key = `${notification.userId}\0${notification.message}`;
      if (seen.has(key)) duplicateIds.push(notification.id);
      else seen.add(key);
    }

    if (process.argv.includes("--apply") && duplicateIds.length > 0) {
      const result = await prisma.notification.deleteMany({
        where: { id: { in: duplicateIds } },
      });
      console.info(`Deleted ${result.count} newer duplicate notification(s).`);
      return;
    }

    console.info(
      `Found ${duplicateIds.length} duplicate notification(s). Run with --apply to retain the oldest row and delete newer copies.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("Notification duplicate cleanup failed.", error);
  process.exitCode = 1;
});
