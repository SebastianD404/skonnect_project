import { config } from "dotenv";

config({ path: [".env.local", ".env"] });

const expiredTitle = "Final Notice: SKEAP Requirement Deadline Passed";

async function main() {
  const { prisma } = await import("@/lib/prisma");
  try {
    const notifications = await prisma.notification.findMany({
      where: { message: { startsWith: `${expiredTitle}\n\n` } },
      select: { id: true, userId: true, message: true, createdAt: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });

    const seen = new Set<string>();
    const duplicateIds: string[] = [];
    for (const notification of notifications) {
      const key = [
        notification.userId,
        notification.message,
        notification.createdAt.toISOString(),
      ].join("\0");
      if (seen.has(key)) {
        duplicateIds.push(notification.id);
      } else {
        seen.add(key);
      }
    }

    if (process.argv.includes("--apply") && duplicateIds.length > 0) {
      const result = await prisma.notification.deleteMany({
        where: { id: { in: duplicateIds } },
      });
      console.info(`Deleted ${result.count} exact duplicate deadline notifications.`);
    } else {
      console.info(
        `Found ${duplicateIds.length} exact duplicate deadline notifications. ` +
          "Run with --apply to delete only the later identical rows.",
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("SKEAP deadline notification deduplication failed.", error);
  process.exitCode = 1;
});
