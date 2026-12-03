import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Check, LogOut } from "lucide-react";
import KKProfilingForm from "@/app/programs/kk-profiling-form";
import { ensureProfile } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import { getKkProfilingApplicationStage } from "@/lib/kk-profiling-application-status";

export default async function KkProfilingOnboardingPage({
  searchParams,
}: {
  searchParams?: Promise<{ from?: string; notice?: string }>;
}) {
  const query = searchParams ? await searchParams : {};
  const supabase = await createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();

  if (!authUser) {
    redirect("/signup?next=%2Fprograms%2Fkk-profiling");
  }

  const appUser = await ensureProfile(authUser);
  if (!appUser) {
    redirect("/login?next=%2Fprograms%2Fkk-profiling");
  }

  const userWithKkData = await prisma.user.findUnique({
    where: { id: appUser.id },
    select: {
      kkProfile: { select: { isVerified: true } },
      profilingRegistrations: {
        where: { program: "KK" },
        orderBy: { submittedAt: "desc" },
        take: 1,
        select: { reviewStatus: true },
      },
    },
  });
  const latestStatus = userWithKkData?.profilingRegistrations?.[0]?.reviewStatus;
  const applicationStage = getKkProfilingApplicationStage(
    latestStatus,
    userWithKkData?.kkProfile?.isVerified === true,
  );

  if (applicationStage === "in_progress" || applicationStage === "approved") {
    redirect("/programs/kk-profiling/status");
  }

  return (
    <main className="mx-auto max-w-7xl px-4 pb-10 sm:px-6 lg:px-8">
      <div className="mx-auto mb-5 flex w-full max-w-4xl flex-nowrap items-center justify-between gap-4">
        <Link
          href="/youth/dashboard"
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-slate-800 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Dashboard
        </Link>
        <a
          href="/logout"
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-slate-600 transition-colors hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign out
        </a>
      </div>
      <ol
        aria-label="Onboarding progress"
        className="mx-auto mb-6 grid max-w-4xl grid-cols-3 items-start gap-2 rounded-2xl border border-slate-200/80 bg-white/90 p-4 shadow-lg shadow-slate-900/5 ring-1 ring-white/80 backdrop-blur-md sm:mb-8 sm:px-8 sm:py-5"
      >
        <li className="relative flex flex-col items-center gap-2 text-center after:absolute after:left-1/2 after:top-4 after:z-0 after:h-px after:w-[calc(100%_+_0.5rem)] after:content-[''] after:bg-gradient-to-r after:from-emerald-300 after:to-[#0F3D5C]">
          <span className="relative z-10 flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 ring-4 ring-white">
            <Check className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="text-xs font-semibold text-slate-700 sm:text-sm">Account Details</span>
          <span className="sr-only">Complete</span>
        </li>
        <li
          aria-current="step"
          className="relative flex flex-col items-center gap-2 text-center after:absolute after:left-1/2 after:top-4 after:z-0 after:h-px after:w-[calc(100%_+_0.5rem)] after:content-[''] after:bg-slate-200"
        >
          <span className="relative z-10 flex h-8 w-8 items-center justify-center rounded-full bg-[#0F3D5C] text-sm font-bold text-white ring-4 ring-[#0F3D5C]/10 shadow-md shadow-[#0F3D5C]/20">
            2
          </span>
          <span className="text-xs font-bold text-[#0F3D5C] sm:text-sm">KK Profiling</span>
          <span className="sr-only">Current step</span>
        </li>
        <li className="flex flex-col items-center gap-2 text-center">
          <span className="relative z-10 flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 bg-white text-sm font-semibold text-slate-400 ring-4 ring-white">
            3
          </span>
          <span className="text-xs font-semibold text-slate-500 sm:text-sm">
            SKEAP Application (Optional)
          </span>
          <span className="sr-only">Optional upcoming step</span>
        </li>
      </ol>

      <section
        id="kk-profiling-form"
        className="mx-auto max-w-4xl rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm sm:p-8"
      >
        <KKProfilingForm
          showProfileRequiredNotice={query.notice === "kk-profile-required"}
          isFromSkeap={query.from === "skeap"}
        />
      </section>
    </main>
  );
}
