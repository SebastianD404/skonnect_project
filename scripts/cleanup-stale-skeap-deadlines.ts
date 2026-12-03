import { config } from "dotenv";

config({ path: [".env.local", ".env"] });

const semester = "2026-2027 Second Semester";
const staleDeadlineText = "November 24, 2026";
const finalNoticeTitle = "Final Notice: SKEAP Requirement Deadline Passed";
const expectedLiveDeadline = "2026-12-17T17:18";

function formatManilaDateTime(value: Date) {
  const manilaDate = new Date(value.getTime() + 8 * 60 * 60 * 1000);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${manilaDate.getUTCFullYear()}-${pad(manilaDate.getUTCMonth() + 1)}-${pad(manilaDate.getUTCDate())}T${pad(manilaDate.getUTCHours())}:${pad(manilaDate.getUTCMinutes())}`;
}

async function main() {
  const { prisma } = await import("@/lib/prisma");
  try {
    const schedule = await prisma.academicTermSchedule.findUnique({
      where: { semester },
      select: { id: true, closesAt: true },
    });
    if (!schedule || formatManilaDateTime(schedule.closesAt) !== expectedLiveDeadline) {
      console.info(
        `No cleanup performed: ${semester} does not have the expected live deadline (${expectedLiveDeadline} PHT).`,
      );
      return;
    }

    const grantees = await prisma.grantee.findMany({
      where: {
        status: { in: ["ACTIVE", "PROBATIONARY"] },
        complianceDeadlineSemester: semester,
      },
      select: { id: true, userId: true, complianceDeadlineAt: true },
    });
    const granteesWithStaleDeadline = grantees.filter(
      (grantee) => grantee.complianceDeadlineAt?.getTime() !== schedule.closesAt.getTime(),
    );
    const userIds = grantees.map((grantee) => grantee.userId);
    const staleNotifications = userIds.length
      ? await prisma.notification.findMany({
          where: {
            userId: { in: userIds },
            AND: [
              { message: { contains: finalNoticeTitle } },
              { message: { contains: staleDeadlineText } },
            ],
          },
          select: { id: true },
        })
      : [];

    if (process.argv.includes("--apply")) {
      await prisma.$transaction(async (transaction) => {
        if (staleNotifications.length) {
          await transaction.notification.deleteMany({
            where: { id: { in: staleNotifications.map(({ id }) => id) } },
          });
        }
        if (granteesWithStaleDeadline.length) {
          await transaction.grantee.updateMany({
            where: { id: { in: granteesWithStaleDeadline.map(({ id }) => id) } },
            data: { complianceDeadlineAt: schedule.closesAt },
          });
        }
      });
      console.info(
        `Cleaned ${staleNotifications.length} stale notice(s) and synchronized ${granteesWithStaleDeadline.length} stale grantee deadline(s).`,
      );
      return;
    }

    console.info(
      `Dry run: ${staleNotifications.length} stale notice(s) and ${granteesWithStaleDeadline.length} stale grantee deadline(s) match. ` +
        "Run with --apply to delete those notices and synchronize those deadline fields.",
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("Stale SKEAP deadline cleanup failed.", error);
  process.exitCode = 1;
});
