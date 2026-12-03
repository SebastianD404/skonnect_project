import { NextResponse } from "next/server";
import { createClient } from "../../../lib/supabase/server";
import { Prisma, Role, ReminderType } from "@prisma/client";
import { prisma } from "../../../lib/prisma";
import { ensureProfile } from "../../../lib/auth";
import { parseReminderOffsets } from "../../../lib/reminders";
import { writeAuditLog } from "../../../lib/audit/logger";
import { getAcademicTermScheduleState, parseManilaDateTime } from "@/lib/academic-term-schedule";
import { MAX_SCHEDULED_TERMS } from "@/lib/academic-term-schedule-constants";
import {
  getCurrentManilaAcademicSemester,
  isAcademicSemesterAfter,
  isAllowedAcademicSemester,
} from "@/lib/semester-progress";
import {
  parseSkeapEducationLevelCodes,
  type SkeapEducationLevelCode,
} from "@/lib/skeap-education";
import {
  getActiveSkeapEducationLevels,
  setActiveSkeapEducationLevels,
} from "@/lib/skeap-program-config";
import { getAcademicYearDateRange, getCurrentAcademicYear } from "@/lib/semester";
import { getSkeapCapacitySnapshot } from "@/lib/skeap-capacity";
import { getSkeapWaitlistCycleState } from "@/lib/skeap-waitlist-cycle";
import { notifyGranteesToUploadRequirements } from "@/lib/grantee-notifications";
import { refreshSystemUsersAdminView } from "@/lib/application-admin-view-refresh";
import {
  getSkeapWaitlistOfferDays,
  setSkeapWaitlistOfferDays,
} from "@/lib/skeap-waitlist-offers";
import {
  getGranteeComplianceProbationDays,
  setGranteeComplianceProbationDays,
} from "@/lib/skeap-compliance-probation";

const DEFAULT_SETTINGS = {
  inquiryAlerts: true,
  submissionAlerts: true,
  skeapReminderOffsets: "7, 3, 1",
};

type AppUserWithSettings = {
  id: string;
  authId: string;
  email: string;
  fullName: string;
  role: Role;
  settings: { inquiryAlerts: boolean; submissionAlerts: boolean } | null;
};

async function getAppUser(authUser: { id?: string; user?: { id?: string } }): Promise<AppUserWithSettings | null> {
  const linkedUser = await ensureProfile(authUser);
  if (!linkedUser) return null;
  const user = await prisma.user.findUnique({ where: { id: linkedUser.id } });
  return user as unknown as AppUserWithSettings | null;
}

async function getReminderSettings() {
  const skeap = await prisma.reminderSetting.findUnique({
    where: { type: ReminderType.SKEAP_APPLICATION },
    select: { offsets: true },
  });

  const skeapOffsets = Array.isArray(skeap?.offsets) ? skeap.offsets : [];

  return {
    skeapReminderOffsets: skeapOffsets.length > 0 ? skeapOffsets.join(", ") : DEFAULT_SETTINGS.skeapReminderOffsets,
  };
}

async function upsertReminderSetting(
  client: Prisma.TransactionClient,
  type: ReminderType,
  offsets: number[]
) {
  return client.reminderSetting.upsert({
    where: { type },
    create: {
      type,
      offsets,
      deadline: null,
    },
    update: {
      offsets,
      deadline: null,
    },
  });
}

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const appUser = await getAppUser(user);
    if (!appUser || (appUser.role !== Role.SK_OFFICIAL && appUser.role !== Role.SUPER_ADMIN)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const reminderSettings = await getReminderSettings();
    const activeSkeapEducationLevels = await getActiveSkeapEducationLevels();
    const { schedules: academicTermSchedules, window: academicTermWindow } =
      await getAcademicTermScheduleState();
    const assignedGrantees = await prisma.grantee.findMany({
      where: {
        status: { in: ["ACTIVE", "PROBATIONARY"] },
        entryAcademicYear: { not: null },
        entrySemester: { not: null },
      },
      select: {
        id: true,
        entryAcademicYear: true,
        entrySemester: true,
        user: { select: { fullName: true } },
        submissions: {
          where: { status: "APPROVED" },
          select: { semester: true },
        },
        payout: {
          select: {
            semester: true,
            status: true,
            disbursedAt: true,
            claimedAt: true,
          },
        },
      },
    });
    const activeGranteeTermGroups = new Map<string, { term: string; grantees: Array<{ id: string; fullName: string }> }>();
    for (const grantee of assignedGrantees) {
      const term = `${grantee.entryAcademicYear} ${grantee.entrySemester}`;
      const hasApprovedEntrySubmission = grantee.submissions.some(
        (submission) => submission.semester.trim() === term,
      );
      const hasDisbursedEntryPayout =
        grantee.payout?.semester === term &&
        (grantee.payout.disbursedAt !== null ||
          grantee.payout.claimedAt !== null ||
          grantee.payout.status === "DISBURSED_UNCONFIRMED" ||
          grantee.payout.status === "CONFIRMED");
      if (hasApprovedEntrySubmission || hasDisbursedEntryPayout) continue;

      const group = activeGranteeTermGroups.get(term) ?? { term, grantees: [] };
      group.grantees.push({ id: grantee.id, fullName: grantee.user.fullName });
      activeGranteeTermGroups.set(term, group);
    }
    const activeGranteeTerms = Array.from(activeGranteeTermGroups.values()).map((group) => ({
      ...group,
      count: group.grantees.length,
    }));
    const cycle = getCurrentAcademicYear();
    const cycleRange = getAcademicYearDateRange(cycle);
    if (!cycleRange) throw new Error("Unable to determine the active SKEAP cycle.");
    const [
      waitlistCycleState,
      totalWaitlisted,
      capacitySnapshot,
      waitlistOfferDays,
      granteeComplianceProbationDays,
    ] = await Promise.all([
      getSkeapWaitlistCycleState(cycle),
      prisma.skeapApplication.count({
        where: {
          status: "WAITLISTED",
          submittedAt: { gte: cycleRange.start, lt: cycleRange.end },
        },
      }),
      getSkeapCapacitySnapshot(),
      getSkeapWaitlistOfferDays(),
      getGranteeComplianceProbationDays(),
    ]);

    return NextResponse.json({
      fullName: appUser.fullName ?? "",
      email: appUser.email,
      settings: appUser.settings ?? DEFAULT_SETTINGS,
      reminderSettings,
      waitlistOfferDays,
      granteeComplianceProbationDays,
      activeSkeapEducationLevels,
      academicTermSchedules: academicTermSchedules.map((schedule) => ({
        ...schedule,
        opensAt: schedule.opensAt.toISOString(),
        closesAt: schedule.closesAt.toISOString(),
      })),
      activeGranteeTerms,
      academicTermWindow,
      skeapWaitlistState: {
        cycle,
        isClosed: waitlistCycleState.isClosed,
        totalWaitlisted: waitlistCycleState.isClosed
          ? waitlistCycleState.totalWaitlisted
          : totalWaitlisted,
        isFull: capacitySnapshot.isFull,
      },
    });
  } catch (error) {
    console.error("Failed to load admin and academic term settings:", error);
    return NextResponse.json({ error: "Unable to load settings. Please try again." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const appUser = await getAppUser(user);
  if (!appUser || (appUser.role !== Role.SK_OFFICIAL && appUser.role !== Role.SUPER_ADMIN)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const payload = await request.json().catch(() => null);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "Invalid settings request." }, { status: 400 });
  }
  const {
    fullName,
    email,
    newPassword,
    confirmPassword,
    inquiryAlerts,
    submissionAlerts,
    skeapReminderOffsets,
    waitlistOfferDays: rawWaitlistOfferDays,
    granteeComplianceProbationDays: rawGranteeComplianceProbationDays,
    activeSkeapEducationLevels: rawActiveSkeapEducationLevels,
    academicTermSchedules,
    deletedAcademicTermScheduleIds,
  } = payload;

  let parsedWaitlistOfferDays: number | undefined;
  if (rawWaitlistOfferDays !== undefined) {
    const value =
      typeof rawWaitlistOfferDays === "number"
        ? rawWaitlistOfferDays
        : typeof rawWaitlistOfferDays === "string" && rawWaitlistOfferDays.trim()
          ? Number(rawWaitlistOfferDays)
          : Number.NaN;
    if (!Number.isInteger(value) || value < 1 || value > 30) {
      return NextResponse.json(
        { error: "Physical verification deadline window must be a whole number between 1 and 30 days." },
        { status: 400 },
      );
    }
    parsedWaitlistOfferDays = value;
  }

  let parsedGranteeComplianceProbationDays: number | undefined;
  if (rawGranteeComplianceProbationDays !== undefined) {
    const value =
      typeof rawGranteeComplianceProbationDays === "number"
        ? rawGranteeComplianceProbationDays
        : typeof rawGranteeComplianceProbationDays === "string" && rawGranteeComplianceProbationDays.trim()
          ? Number(rawGranteeComplianceProbationDays)
          : Number.NaN;
    if (!Number.isInteger(value) || value < 1 || value > 365) {
      return NextResponse.json(
        { error: "Grantee compliance probation window must be a whole number between 1 and 365 days." },
        { status: 400 },
      );
    }
    parsedGranteeComplianceProbationDays = value;
  }

  let parsedActiveSkeapEducationLevels: SkeapEducationLevelCode[] | undefined;
  if (rawActiveSkeapEducationLevels !== undefined) {
    const parsedLevels = parseSkeapEducationLevelCodes(rawActiveSkeapEducationLevels);
    if (!parsedLevels?.length) {
      return NextResponse.json(
        { error: "Select at least one valid education category for the current SKEAP cycle." },
        { status: 400 }
      );
    }
    parsedActiveSkeapEducationLevels = parsedLevels;
  }

  let parsedAcademicTermSchedules:
    | Array<{ id?: string; semester: string; opensAt: Date; closesAt: Date }>
    | undefined;
  let existingSchedules: Array<{
    id: string;
    semester: string;
    opensAt: Date;
    closesAt: Date;
    createdAt: Date;
    updatedAt: Date;
  }> = [];
  if (academicTermSchedules !== undefined) {
    if (!Array.isArray(academicTermSchedules) || academicTermSchedules.length > 30) {
      return NextResponse.json({ error: "Provide a valid academic term schedule list." }, { status: 400 });
    }
    parsedAcademicTermSchedules = [];
    const semesterNames = new Set<string>();
    for (const item of academicTermSchedules) {
      const semester = typeof item?.semester === "string" ? item.semester.trim() : "";
      const opensAt = parseManilaDateTime(item?.opensAt);
      const closesAt = parseManilaDateTime(item?.closesAt);
      if (!isAllowedAcademicSemester(semester) || !opensAt || !closesAt || opensAt >= closesAt) {
        return NextResponse.json(
          { error: "Each schedule needs a valid academic term, opening date, and later deadline. Times use Asia/Manila." },
          { status: 400 }
        );
      }
      if (semesterNames.has(semester)) {
        return NextResponse.json({ error: `A schedule already exists for ${semester}.` }, { status: 400 });
      }
      semesterNames.add(semester);
      parsedAcademicTermSchedules.push({
        ...(typeof item.id === "string" ? { id: item.id } : {}),
        semester,
        opensAt,
        closesAt,
      });
    }
    if (
      deletedAcademicTermScheduleIds !== undefined &&
      (!Array.isArray(deletedAcademicTermScheduleIds) ||
        deletedAcademicTermScheduleIds.some((id) => typeof id !== "string"))
    ) {
      return NextResponse.json({ error: "Invalid academic schedule removal list." }, { status: 400 });
    }
    const parsedSchedules = parsedAcademicTermSchedules ?? [];
    const deletedIds = (deletedAcademicTermScheduleIds ?? []) as string[];
    if (
      new Set(deletedIds).size !== deletedIds.length ||
      deletedIds.some((id) => parsedSchedules.some((schedule) => schedule.id === id))
    ) {
      return NextResponse.json({ error: "An academic schedule cannot be edited and removed at the same time." }, { status: 400 });
    }
    existingSchedules = await prisma.academicTermSchedule.findMany({
      select: { id: true, semester: true, opensAt: true, closesAt: true, createdAt: true, updatedAt: true },
    });
    const existingById = new Map(existingSchedules.map((schedule) => [schedule.id, schedule]));
    if (
      deletedIds.some((id) => !existingById.has(id)) ||
      parsedSchedules.some((schedule) => schedule.id && existingById.get(schedule.id)?.semester !== schedule.semester)
    ) {
      return NextResponse.json({ error: "An academic term schedule changed. Reload settings and try again." }, { status: 409 });
    }
    const persistedBySemester = new Set(existingSchedules.map((schedule) => schedule.semester));
    if (
      parsedSchedules.some(
        (schedule) => !schedule.id && persistedBySemester.has(schedule.semester) && !deletedIds.some((id) => existingById.get(id)?.semester === schedule.semester)
      )
    ) {
      return NextResponse.json({ error: "A schedule already exists for this academic term." }, { status: 409 });
    }
    const now = new Date();
    const currentlyOpenSchedule = existingSchedules.find(
      (schedule) => schedule.opensAt <= now && schedule.closesAt >= now,
    );
    const termFloor = currentlyOpenSchedule?.semester ?? getCurrentManilaAcademicSemester(now);
    if (
      parsedSchedules.some(
        (schedule) => !schedule.id && !isAcademicSemesterAfter(schedule.semester, termFloor),
      )
    ) {
      return NextResponse.json(
        { error: `New schedules must be later than ${termFloor}. Past or current academic terms cannot be added.` },
        { status: 400 },
      );
    }
    const editedIds = new Set(parsedSchedules.flatMap((schedule) => schedule.id ? [schedule.id] : []));
    const removedIds = new Set(deletedIds);
    const newSemesters = new Set(parsedSchedules.filter((schedule) => !schedule.id).map((schedule) => schedule.semester));
    const untouchedSchedules = existingSchedules.filter(
      (schedule) =>
        !editedIds.has(schedule.id) &&
        !removedIds.has(schedule.id) &&
        !newSemesters.has(schedule.semester)
    );
    const allSchedules = [
      ...untouchedSchedules,
      ...parsedSchedules.map(({ semester, opensAt, closesAt }) => ({ semester, opensAt, closesAt })),
    ].sort((a, b) => a.opensAt.getTime() - b.opensAt.getTime());
    if (allSchedules.length > MAX_SCHEDULED_TERMS) {
      return NextResponse.json(
        { error: `Maximum limit reached (${MAX_SCHEDULED_TERMS} terms).` },
        { status: 400 }
      );
    }
    for (let index = 1; index < allSchedules.length; index += 1) {
      if (allSchedules[index].opensAt <= allSchedules[index - 1].closesAt) {
        return NextResponse.json(
          { error: "Academic submission windows cannot overlap. Adjust the opening date or deadline." },
          { status: 400 }
        );
      }
    }
  }

  if (!fullName || !email) {
    return NextResponse.json({ error: "Name and email are required." }, { status: 400 });
  }

  if (newPassword && newPassword !== confirmPassword) {
    return NextResponse.json({ error: "Passwords do not match." }, { status: 400 });
  }

  const authUpdatePayload: { email?: string; password?: string } = {};
  if (email !== appUser.email) {
    authUpdatePayload.email = email;
  }
  if (newPassword) {
    authUpdatePayload.password = newPassword;
  }

  if (Object.keys(authUpdatePayload).length > 0) {
    const { error: authError } = await supabase.auth.updateUser(authUpdatePayload);
    if (authError) {
      return NextResponse.json({ error: authError.message }, { status: 400 });
    }
  }

  try {
    const previousSettings = await getReminderSettings();
    const nextProfileSettings = {
      inquiryAlerts: Boolean(inquiryAlerts),
      submissionAlerts: Boolean(submissionAlerts),
    };

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: appUser.id },
        data: {
          fullName,
          email,
          settings: nextProfileSettings,
        } as unknown as Prisma.UserUpdateInput,
      });

      await upsertReminderSetting(
        tx,
        ReminderType.SKEAP_APPLICATION,
        parseReminderOffsets(String(skeapReminderOffsets ?? ""))
      );

      if (parsedWaitlistOfferDays !== undefined) {
        const previousWaitlistOfferDays = await getSkeapWaitlistOfferDays(tx);
        if (previousWaitlistOfferDays !== parsedWaitlistOfferDays) {
          const savedSetting = await setSkeapWaitlistOfferDays(
            parsedWaitlistOfferDays,
            tx,
          );
          await writeAuditLog(tx, {
            action: "UPDATE_SKEAP_WAITLIST_OFFER_DAYS",
            actorId: appUser.id,
            targetTable: "system_settings",
            targetId: savedSetting.key,
            beforeData: { waitlistOfferDays: previousWaitlistOfferDays },
            afterData: { waitlistOfferDays: parsedWaitlistOfferDays },
            metadata: { waitlistOfferDays: parsedWaitlistOfferDays },
          });
        }
      }

      if (parsedGranteeComplianceProbationDays !== undefined) {
        const previousDays = await getGranteeComplianceProbationDays(tx);
        if (previousDays !== parsedGranteeComplianceProbationDays) {
          const savedSetting = await setGranteeComplianceProbationDays(
            parsedGranteeComplianceProbationDays,
            tx,
          );
          await writeAuditLog(tx, {
            action: "UPDATE_GRANTEE_COMPLIANCE_PROBATION_DAYS",
            actorId: appUser.id,
            targetTable: "admin_settings",
            targetId: savedSetting.key,
            beforeData: { granteeComplianceProbationDays: previousDays },
            afterData: { granteeComplianceProbationDays: parsedGranteeComplianceProbationDays },
            metadata: { granteeComplianceProbationDays: parsedGranteeComplianceProbationDays },
          });
        }
      }

      if (parsedActiveSkeapEducationLevels) {
        const previousLevels = await getActiveSkeapEducationLevels(tx);
        const educationLevelsChanged =
          parsedActiveSkeapEducationLevels.length !== previousLevels.length ||
          parsedActiveSkeapEducationLevels.some((level) => !previousLevels.includes(level));
        if (educationLevelsChanged) {
          const savedSetting = await setActiveSkeapEducationLevels(
            parsedActiveSkeapEducationLevels,
            tx,
          );
          await writeAuditLog(tx, {
            action: "UPDATE_SKEAP_EDUCATION_LEVELS",
            actorId: appUser.id,
            targetTable: "system_settings",
            targetId: savedSetting.key,
            beforeData: { activeEducationLevels: previousLevels },
            afterData: { activeEducationLevels: parsedActiveSkeapEducationLevels },
            metadata: { activeEducationLevels: parsedActiveSkeapEducationLevels },
          });
        }
      }

      if (parsedAcademicTermSchedules) {
        const deletedScheduleIds = deletedAcademicTermScheduleIds as string[] | undefined;
        const deletedScheduleIdSet = new Set(deletedScheduleIds ?? []);
        if (deletedScheduleIds?.length) {
          const removedSchedules = await tx.academicTermSchedule.findMany({
            where: { id: { in: deletedScheduleIds } },
          });
          await tx.academicTermSchedule.deleteMany({ where: { id: { in: deletedScheduleIds } } });
          for (const schedule of removedSchedules) {
            await writeAuditLog(tx, {
              action: "DELETE_ACADEMIC_TERM_SCHEDULE",
              actorId: appUser.id,
              targetTable: "academic_term_schedules",
              targetId: schedule.id,
              beforeData: schedule,
              afterData: null,
              metadata: { target: schedule.semester },
            });
          }
        }

        const existingById = new Map(existingSchedules.map((schedule) => [schedule.id, schedule]));
        const existingBySemester = new Map(
          existingSchedules
            .filter((schedule) => !deletedScheduleIdSet.has(schedule.id))
            .map((schedule) => [schedule.semester, schedule])
        );
        for (const schedule of parsedAcademicTermSchedules) {
          const before = schedule.id
            ? existingById.get(schedule.id)
            : existingBySemester.get(schedule.semester);
          if (schedule.id && (!before || before.semester !== schedule.semester)) {
            throw new Error("An academic term schedule could not be found.");
          }
          const saved = schedule.id
            ? await tx.academicTermSchedule.update({
                where: { id: schedule.id },
                data: { opensAt: schedule.opensAt, closesAt: schedule.closesAt },
              })
            : await tx.academicTermSchedule.upsert({
                where: { semester: schedule.semester },
                create: {
                  semester: schedule.semester,
                  opensAt: schedule.opensAt,
                  closesAt: schedule.closesAt,
                },
                update: {
                  opensAt: schedule.opensAt,
                  closesAt: schedule.closesAt,
                },
              });
          if (
            !before ||
            before.opensAt.getTime() !== saved.opensAt.getTime() ||
            before.closesAt.getTime() !== saved.closesAt.getTime()
          ) {
            await tx.grantee.updateMany({
              where: {
                status: { in: ["ACTIVE", "PROBATIONARY"] },
                complianceDeadlineSemester: saved.semester,
              },
              data: { complianceDeadlineAt: saved.closesAt },
            });
          }
          await writeAuditLog(tx, {
            action: "UPDATE_ACADEMIC_TERM_SCHEDULE",
            actorId: appUser.id,
            targetTable: "academic_term_schedules",
            targetId: saved.id,
            beforeData: before,
            afterData: saved,
            metadata: { target: schedule.semester },
          });
        }
      }

      await writeAuditLog(tx, {
        action: "UPDATE_ADMIN_PROFILE_SETTINGS",
        actorId: appUser.id,
        targetTable: "users",
        targetId: appUser.id,
        beforeData: {
          fullName: appUser.fullName,
          email: appUser.email,
          settings: appUser.settings,
        },
        afterData: {
          fullName,
          email,
          settings: nextProfileSettings,
        },
      });

      await writeAuditLog(tx, {
        action: "UPDATE_REMINDER_SETTINGS",
        actorId: appUser.id,
        targetTable: "reminder_settings",
        targetId: ReminderType.SKEAP_APPLICATION,
        beforeData: previousSettings,
        afterData: {
          skeapReminderOffsets,
        },
        metadata: {
          target: appUser.fullName,
          targetId: appUser.id,
        },
      });
    });

    if (appUser.fullName !== fullName || appUser.email !== email) {
      await refreshSystemUsersAdminView();
    }

    const { schedules: savedSchedules, window: academicTermWindow } =
      await getAcademicTermScheduleState();
    const savedActiveSkeapEducationLevels = await getActiveSkeapEducationLevels();
    const now = new Date();
    const editedScheduleTerms = new Set(
      (parsedAcademicTermSchedules ?? [])
        .filter((schedule) => {
          const previous = schedule.id
            ? existingSchedules.find((item) => item.id === schedule.id)
            : null;
          return (
            !previous ||
            previous.opensAt.getTime() !== schedule.opensAt.getTime() ||
            previous.closesAt.getTime() !== schedule.closesAt.getTime()
          );
        })
        .map((schedule) => schedule.semester)
    );
    const activeEditedSchedules = savedSchedules.filter(
      (schedule) =>
        editedScheduleTerms.has(schedule.semester) &&
        schedule.opensAt <= now &&
        schedule.closesAt >= now
    );
    const uploadNotifications = {
      notified: 0,
      emailSent: 0,
      skipped: 0,
      errors: [] as string[],
    };
    for (const schedule of activeEditedSchedules) {
      const match = /^(\d{4}-\d{4})\s+(First Semester|Second Semester)$/.exec(schedule.semester);
      if (!match) continue;
      try {
        const notificationResult = await notifyGranteesToUploadRequirements({
          schoolYear: match[1],
          semester: match[2],
          deadline: schedule.closesAt,
          trigger: "ADMIN_SETTINGS",
        });
        uploadNotifications.notified += notificationResult.notified;
        uploadNotifications.emailSent += notificationResult.emailSent;
        uploadNotifications.skipped += notificationResult.skipped;
        uploadNotifications.errors.push(...notificationResult.errors);
      } catch (error) {
        console.error(`Settings saved, but upload notifications failed for ${schedule.semester}:`, error);
        uploadNotifications.errors.push(`Notifications failed for ${schedule.semester}.`);
      }
    }

    return NextResponse.json({
      success: true,
      activeSkeapEducationLevels: savedActiveSkeapEducationLevels,
      waitlistOfferDays: await getSkeapWaitlistOfferDays(),
      granteeComplianceProbationDays: await getGranteeComplianceProbationDays(),
      academicTermSchedules: savedSchedules.map((schedule) => ({
        ...schedule,
        opensAt: schedule.opensAt.toISOString(),
        closesAt: schedule.closesAt.toISOString(),
      })),
      academicTermWindow,
      uploadNotifications,
    });
  } catch (error) {
    console.error("Failed to update admin and academic term settings:", error);
    return NextResponse.json({ error: "Failed to update settings." }, { status: 500 });
  }
}
