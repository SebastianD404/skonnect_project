import { config } from "dotenv";

config({ path: [".env.local", ".env"] });

async function main() {
  const [{ prisma }, { reconcileOrphanedUsers }] = await Promise.all([
    import("@/lib/prisma"),
    import("@/lib/delete-user"),
  ]);
  try {
    const dryRun = !process.argv.includes("--apply");
    const result = await reconcileOrphanedUsers({ dryRun });
    console.info("Orphaned-user reconciliation completed.", result);
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .catch((error: unknown) => {
    console.error("Orphaned-user reconciliation failed.", error);
    process.exitCode = 1;
  });
