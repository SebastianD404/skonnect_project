import { NextResponse } from "next/server";
import { ensureProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { databaseUnavailableResponse } from "@/lib/database-errors";
import { countUnreadUserNotifications } from "@/lib/user-notifications";

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ count: 0 }, { status: 401 });

    const appUser = await ensureProfile(user);
    if (!appUser) return NextResponse.json({ count: 0 }, { status: 401 });

    const unreadCount = await countUnreadUserNotifications(appUser.id);

    return NextResponse.json({ count: unreadCount });
  } catch (error) {
    const unavailable = databaseUnavailableResponse(error, "GET /api/my/notifications/unread-count");
    if (unavailable) return unavailable;
    throw error;
  }
}
