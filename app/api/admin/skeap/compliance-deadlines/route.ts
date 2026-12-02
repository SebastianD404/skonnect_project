import { NextResponse } from "next/server";
import { ensureProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { syncComplianceDeadlines } from "@/lib/compliance-deadlines";

export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const appUser = await ensureProfile(user);
  if (!appUser) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (appUser.role !== "SK_OFFICIAL" && appUser.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  try {
    const result = await syncComplianceDeadlines();
    return NextResponse.json({ ...result, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error("Admin-triggered SKEAP deadline check failed:", error);
    return NextResponse.json({ error: "Deadline check failed." }, { status: 500 });
  }
}
