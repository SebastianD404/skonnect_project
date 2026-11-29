import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import {
  runGranteeUploadRequirementReminders,
  runWaitlistOfferJobs,
} from "@/lib/deadline-reminder-runner";
import { getAcademicTermScheduleState } from "@/lib/academic-term-schedule";
import {
  getSkeapComplianceSemester,
  syncSkeapComplianceProbation,
} from "@/lib/skeap-compliance-probation";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  }

  const provided = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const now = new Date();
    const { schedules } = await getAcademicTermScheduleState(now);
    const [result, waitlistJobs, complianceProbation] = await Promise.all([
      runGranteeUploadRequirementReminders(),
      runWaitlistOfferJobs(),
      syncSkeapComplianceProbation({
        semester: getSkeapComplianceSemester(schedules, now),
        now,
      }),
    ]);
    return NextResponse.json({ ok: true, ...result, waitlistJobs, complianceProbation });
  } catch (error) {
    console.error("Scheduled deadline reminder run failed:", error);
    return NextResponse.json({ error: "Deadline reminder run failed." }, { status: 500 });
  }
}
