import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ensureProfile } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const db = prisma;

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return NextResponse.json({ messages: [] }, { status: 401 });

  const appUser = await ensureProfile(user);
  if (!appUser) return NextResponse.json({ messages: [] }, { status: 401 });

  const [messages, deadlineNotifications] = await Promise.all([
    db.granteeMessage.findMany({
      where: { userId: appUser.id },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: { id: true, subject: true, body: true, createdAt: true },
    }),
    db.notification.findMany({
      where: {
        userId: appUser.id,
        OR: [
          { sourceKey: { startsWith: "skeap-compliance-deadline:" } },
          { sourceKey: { startsWith: "skeap-compliance-expired:" } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, message: true, createdAt: true },
    }),
  ]);

  const normalizedMessages = messages.map((message) => {
    if (message.subject !== "KK Profiling application returned for edits") return message;

    return {
      ...message,
      body: message.body
        .replace(/\s*Sign in to your account to make the requested changes and resubmit\.\s*$/i, "")
        .trimEnd(),
    };
  });

  const deadlineMessages = deadlineNotifications.map((notification) => {
    const [subject, ...bodyParts] = (notification.message ?? "").split("\n\n");
    return {
      id: `deadline-${notification.id}`,
      subject: subject || "SKEAP requirement deadline",
      body: bodyParts.join("\n\n"),
      createdAt: notification.createdAt,
    };
  });

  return NextResponse.json({
    messages: [...normalizedMessages, ...deadlineMessages]
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
      .slice(0, 25),
  });
}
