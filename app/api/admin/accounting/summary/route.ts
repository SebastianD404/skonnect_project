import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { ensureProfile } from "@/lib/auth";
import { getSemesterAccountingSummary } from "@/lib/accounting/semester-summary";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = await ensureProfile(user);
  if (!admin || (admin.role !== Role.SK_OFFICIAL && admin.role !== Role.SUPER_ADMIN)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const semester = request.nextUrl.searchParams.get("semesterId")
      ?? request.nextUrl.searchParams.get("semester")
      ?? undefined;
    const summary = await getSemesterAccountingSummary(semester);
    return NextResponse.json(summary, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Could not load accounting semester summary:", error);
    return NextResponse.json(
      { error: "Unable to load the accounting summary for this semester." },
      { status: 500 },
    );
  }
}
