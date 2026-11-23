import "dotenv/config";

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { prisma } from "@/lib/prisma";

async function setupActiveGranteesMV() {
  const sqlPath = fileURLToPath(
    new URL("../prisma/sql/active-grantees-mv.sql", import.meta.url),
  );
  const sql = await readFile(sqlPath, "utf8");
  const statements = sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);

  try {
    const existingView = await prisma.$queryRaw<{ exists: boolean }[]>`
      SELECT to_regclass('public.active_grantees_mv') IS NOT NULL AS exists
    `;
    if (existingView[0]?.exists) {
      const hasUserFullName = await prisma.$queryRaw<{ exists: boolean }[]>`
        SELECT EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'active_grantees_mv'
            AND column_name = 'user_full_name'
        ) AS exists
      `;
      if (!hasUserFullName[0]?.exists) {
        await prisma.$executeRawUnsafe("DROP MATERIALIZED VIEW active_grantees_mv");
      }
    }

    for (const statement of statements) {
      await prisma.$executeRawUnsafe(statement);
    }

    const apiRoles = await prisma.$queryRaw<{ rolname: string }[]>`
      SELECT rolname
      FROM pg_roles
      WHERE rolname IN ('anon', 'authenticated')
    `;
    for (const { rolname } of apiRoles) {
      await prisma.$executeRawUnsafe(
        `REVOKE ALL ON active_grantees_mv FROM "${rolname}"`,
      );
    }

    console.log("Created active_grantees_mv and its indexes.");
  } finally {
    await prisma.$disconnect();
  }
}

setupActiveGranteesMV().catch((error: unknown) => {
  console.error("Failed to set up active_grantees_mv:", error);
  process.exitCode = 1;
});
