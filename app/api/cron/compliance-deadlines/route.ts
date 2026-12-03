import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { syncComplianceDeadlines } from "@/lib/compliance-deadlines";
import { reconcileOrphanedUsers } from "@/lib/delete-user";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret && process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  }
  if (secret) {
    const provided = Buffer.from(request.headers.get("authorization") ?? "");
    const expected = Buffer.from(`Bearer ${secret}`);
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
  }

  try {
    const orphanReconciliation = await reconcileOrphanedUsers();
    const result = await syncComplianceDeadlines();
    return NextResponse.json({
      ...result,
      orphanReconciliation,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Scheduled SKEAP compliance deadline check failed:", error);
    return NextResponse.json({ error: "Compliance deadline check failed." }, { status: 500 });
  }
}
