import { describe, expect, it } from "vitest";
import { createVerifiedKkYouthCte } from "@/lib/kk-analytics";

describe("verified KK youth query", () => {
  it("ranks the latest registration before applying approval and archive filters", () => {
    const query = createVerifiedKkYouthCte();
    const sql = query.sql;
    const rankingIndex = sql.indexOf("ROW_NUMBER()");
    const uniqueProfilesIndex = sql.indexOf("unique_profiles AS");

    expect(sql).toContain('NULLIF(registration."userId", \'\')');
    expect(sql).toContain("LOWER(BTRIM(registration.\"reviewStatus\")) <> 'superseded'");
    expect(rankingIndex).toBeGreaterThanOrEqual(0);
    expect(uniqueProfilesIndex).toBeGreaterThan(rankingIndex);
    expect(sql.indexOf("identity_rank = 1")).toBeGreaterThan(uniqueProfilesIndex);
    expect(sql.indexOf('LOWER(BTRIM("reviewStatus"))')).toBeGreaterThan(uniqueProfilesIndex);
    expect(sql).toContain('registration."archived_at" AS "archivedAt"');
    expect(sql).toContain('"archivedAt" IS NULL');
  });

  it("keeps the query compatible with schemas that do not yet have archive metadata", () => {
    const sql = createVerifiedKkYouthCte({ archivedAtColumnAvailable: false }).sql;

    expect(sql).toContain('NULL::timestamp AS "archivedAt"');
    expect(sql).not.toContain('registration."archived_at"');
    expect(sql).toContain('"archivedAt" IS NULL');
  });
});
