import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { processUserStorageCleanupQueue } from "@/lib/delete-user";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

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
    const result = await processUserStorageCleanupQueue();
    return NextResponse.json({ ok: result.failed === 0, ...result });
  } catch (error) {
    console.error("Queued user storage cleanup run failed.", error);
    return NextResponse.json({ error: "User storage cleanup failed." }, { status: 500 });
  }
}
