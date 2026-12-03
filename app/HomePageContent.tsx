"use client";

import Link from "next/link";
import HeroCtaButton from "@/app/components/HeroCtaButton";
import OrdinancesSection from "@/components/OrdinancesSection";
import { useAuth } from "@/app/components/AuthProvider";
import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowRight, Mail } from "lucide-react";
import FloatingFeedback from "@/app/components/FloatingFeedback";
import { SkLogo } from "@/app/components/SkLogo";
import AccountRequiredModal from "@/app/components/AccountRequiredModal";
import { useKkProfilingEntry } from "@/app/components/useKkProfilingEntry";
import {
  getKkProfilingApplicationStage,
} from "@/lib/kk-profiling-application-status";
import type { PastGranteeReapplicationState } from "@/lib/past-grantee-reapplication";

const DEFAULT_YOUTH_PORTAL_HERO_IMAGE = "/brgyhall.jpeg";

export default function HomePageContent({
  initialHeroState: initialHeroStateProp,
  initialHeroImageUrl,
  initialKkProfilingApplicationState,
  initialSkeapApplicationState,
}: {
  initialHeroState?: PastGranteeReapplicationState;
  initialHeroImageUrl?: string | null;
  initialKkProfilingApplicationState?: {
    userId: string | null;
    hasApplication: boolean;
    reviewStatus: string | null;
    submittedAt: string | null;
    reviewNotes: string | null;
    isProfileVerified: boolean;
  };
  initialSkeapApplicationState?: {
    userId: string | null;
    hasCurrentApplication: boolean;
  };
}) {
  const initialHeroState = initialHeroStateProp ?? {
    userId: null,
    kkProfileStatus: null,
    isKkProfileVerified: false,
    isPastGrantee: false,
    outcome: null,
    age: null,
    hasActiveOrPendingApplication: false,
    isEligiblePastGrantee: false,
    isApplicationOpen: false,
    openTerm: null,
    nextScheduleHint: "No upcoming SKEAP application period is scheduled.",
  };
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchQuery = searchParams.toString();
  const { user, loading: authLoading } = useAuth();
  const [activeLink, setActiveLink] = useState<string>(pathname);
  const [failedHeroImageUrl, setFailedHeroImageUrl] = useState<string | null>(null);
  const imageError = Boolean(
    initialHeroImageUrl && failedHeroImageUrl === initialHeroImageUrl,
  );
  const isCustomImage = Boolean(initialHeroImageUrl && !imageError);
  const heroImageSrc =
    initialHeroImageUrl && isCustomImage
      ? initialHeroImageUrl
      : DEFAULT_YOUTH_PORTAL_HERO_IMAGE;
  const [approvedKkProfileCount, setApprovedKkProfileCount] = useState<number | null>(null);
  const [activeScholarCount, setActiveScholarCount] = useState<number | null>(null);
  const [loadingMetrics, setLoadingMetrics] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [showKkAccountRequiredModal, setShowKkAccountRequiredModal] = useState(false);
  const [skeapApplicationState, setSkeapApplicationState] = useState<{
    userId: string;
    hasApplication: boolean;
    hasCurrentApplication: boolean;
    reviewStatus: string | null;
    applicationStatus: string | null;
  } | null>(
    initialSkeapApplicationState?.userId
      ? {
          userId: initialSkeapApplicationState.userId,
          hasApplication: initialSkeapApplicationState.hasCurrentApplication,
          hasCurrentApplication: initialSkeapApplicationState.hasCurrentApplication,
          reviewStatus: null,
          applicationStatus: null,
        }
      : null,
  );
  const [kkProfilingApplicationState, setKkProfilingApplicationState] = useState<{
    userId: string;
    hasApplication: boolean;
    hasPendingApplication: boolean;
    reviewStatus: string | null;
    submittedAt: string | null;
    reviewNotes: string | null;
    isProfileVerified: boolean;
  } | null>(
    initialKkProfilingApplicationState?.userId
      ? {
          ...initialKkProfilingApplicationState,
          userId: initialKkProfilingApplicationState.userId,
          hasPendingApplication: ["in_progress", "returned"].includes(
            getKkProfilingApplicationStage(
              initialKkProfilingApplicationState.reviewStatus,
              initialKkProfilingApplicationState.isProfileVerified,
            ),
          ),
        }
      : null,
  );
  const { handleEntry: handleStartKkProfiling, statusModal: kkProfilingStatusModal } =
    useKkProfilingEntry({
      initialApplicationState: kkProfilingApplicationState,
      onError: setAccessError,
    });

  useEffect(() => {
    const params = new URLSearchParams(searchQuery);
    if (params.get("error") !== "unauthorized_role") return;

    const notificationTimer = window.setTimeout(() => {
      setAccessError("You do not have the required permissions to view that page.");
    }, 0);
    params.delete("error");
    const remainingQuery = params.toString();
    router.replace(
      remainingQuery ? `${pathname}?${remainingQuery}` : pathname,
      { scroll: false },
    );
    return () => window.clearTimeout(notificationTimer);
  }, [pathname, router, searchQuery]);

  useEffect(() => {
    let mounted = true;
    if (authLoading || !user?.id || user.role !== "YOUTH") return;
    const userId = user.id;
    let request: AbortController | null = null;

    const checkApplication = async () => {
      request?.abort();
      const controller = new AbortController();
      request = controller;

      try {
        const response = await fetch("/api/skeap/applications", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Failed to check SKEAP application status (${response.status}).`);
        }
        const data = await response.json();
        if (mounted && !controller.signal.aborted) {
          setSkeapApplicationState({
            userId,
            hasApplication: data.hasApplication === true,
            hasCurrentApplication: data.hasCurrentApplication === true,
            reviewStatus: typeof data.reviewStatus === "string" ? data.reviewStatus : null,
            applicationStatus: typeof data.applicationStatus === "string" ? data.applicationStatus : null,
          });
        }
      } catch (error) {
        if (mounted && !controller.signal.aborted) {
          console.error("Could not check SKEAP application status:", error);
        }
      }
    };

    const handleVisible = () => {
      if (document.visibilityState === "visible") void checkApplication();
    };

    void checkApplication();
    window.addEventListener("focus", handleVisible);
    window.addEventListener("pageshow", handleVisible);
    window.addEventListener("skeap-application-submitted", handleVisible);
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      mounted = false;
      request?.abort();
      window.removeEventListener("focus", handleVisible);
      window.removeEventListener("pageshow", handleVisible);
      window.removeEventListener("skeap-application-submitted", handleVisible);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [authLoading, user?.id, user?.role]);

  useEffect(() => {
    let mounted = true;
    if (authLoading || !user?.id || user.role !== "YOUTH") return;
    const userId = user.id;
    const controller = new AbortController();

    const checkKkProfilingApplication = async () => {
      try {
        const response = await fetch("/api/my/kk-profiling-application", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Failed to check KK Profiling application status (${response.status}).`);
        }

        const data = await response.json();
        if (mounted && !controller.signal.aborted) {
          const reviewStatus =
            typeof data.reviewStatus === "string" ? data.reviewStatus : null;
          const isProfileVerified = data.isProfileVerified === true;
          const stage = getKkProfilingApplicationStage(
            reviewStatus,
            isProfileVerified,
          );
          setKkProfilingApplicationState({
            userId,
            hasApplication: data.hasApplication === true,
            hasPendingApplication:
              data.hasPendingApplication === true ||
              stage === "in_progress" ||
              stage === "returned",
            reviewStatus,
            submittedAt: typeof data.submittedAt === "string" ? data.submittedAt : null,
            reviewNotes: typeof data.reviewNotes === "string" ? data.reviewNotes : null,
            isProfileVerified,
          });
        }
      } catch (error) {
        if (mounted && !controller.signal.aborted) {
          console.error("Could not check KK Profiling application status:", error);
        }
      }
    };

    void checkKkProfilingApplication();
    return () => {
      mounted = false;
      controller.abort();
    };
  }, [authLoading, user?.id, user?.role]);

  useEffect(() => {
    let mounted = true;
    setLoadingMetrics(true);

    fetch("/api/homepage-metrics", { cache: "no-store" })
      .then(async (response) => {
        if (!mounted) return;
        if (!response.ok) {
          throw new Error("Failed to load homepage metrics");
        }

        const data = await response.json();
        setApprovedKkProfileCount(
          typeof data.approvedKkProfileCount === "number" ? data.approvedKkProfileCount : null,
        );
        setActiveScholarCount(typeof data.activeScholarCount === "number" ? data.activeScholarCount : null);
      })
      .catch(() => {
        if (mounted) {
          setApprovedKkProfileCount(null);
          setActiveScholarCount(null);
        }
      })
      .finally(() => {
        if (mounted) setLoadingMetrics(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const currentHash = window.location.hash;
    setActiveLink(currentHash === "#programs" ? "#programs" : pathname.startsWith("/programs") ? "/programs" : pathname);

    const handleHashChange = () => {
      const hash = window.location.hash;
      setActiveLink(hash === "#programs" ? "#programs" : window.location.pathname.startsWith("/programs") ? "/programs" : window.location.pathname);
    };

    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [pathname]);

  const navLinkClass = (href: string) =>
    `px-4 py-2 font-semibold transition-all rounded-lg ${activeLink === href ? "text-[#0F3D5C] bg-[#0F3D5C]/10" : "text-[#3C3C3C] hover:text-[#0F3D5C] hover:bg-[#0F3D5C]/5"}`;
  const hasPendingKkProfilingApplication =
    user?.role === "YOUTH" &&
    user.id === kkProfilingApplicationState?.userId &&
    kkProfilingApplicationState?.hasPendingApplication === true;
  const hasCurrentSkeapApplication =
    user?.role === "YOUTH" &&
    user.id === skeapApplicationState?.userId &&
    skeapApplicationState?.hasCurrentApplication === true;
  const hasInitialHeroState = user?.id === initialHeroState.userId;
  const isHeroCtaLoading =
    authLoading ||
    (user?.role === "YOUTH" &&
      user.id !== skeapApplicationState?.userId &&
      !hasInitialHeroState);
  const helpdeskHref =
    initialHeroState.isPastGrantee && hasInitialHeroState
      ? "/youth-dashboard/inquiries"
      : user?.role === "YOUTH"
      ? "/youth-dashboard/inquiries"
      : "/grantee-dashboard/inquiries";

  const handleFooterHomeClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (pathname !== "/" || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }

    event.preventDefault();
    window.scrollTo({ top: 0, behavior: "smooth" });
    window.history.replaceState(null, "", "/");
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#FAFBFC] via-[#F5F7FB] to-[#F0F4FA] text-[#1A1A1A]">
      {pathname === "/youth-dashboard" &&
      user?.role === "YOUTH" &&
      user.id === skeapApplicationState?.userId &&
      (skeapApplicationState?.reviewStatus?.trim().toUpperCase() === "PRE_QUALIFIED" ||
        skeapApplicationState?.applicationStatus === "PRE_QUALIFIED") ? (
        <section
          role="alert"
          className="mx-auto mt-6 flex max-w-7xl items-start gap-4 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-amber-950 shadow-sm sm:mx-6 lg:mx-auto lg:px-6"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <h2 className="font-bold">Step 2: Physical Document Verification Required</h2>
            <p className="mt-1 text-sm leading-6 text-amber-900">
              Your online application has been pre-screened. To receive final approval, you must present the original or Certified True Copies of all uploaded documents to the SK Officials at the Barangay Pico Hall for manual verification.
            </p>
          </div>
        </section>
      ) : null}
      {accessError ? (
        <FloatingFeedback
          message={accessError}
          type="error"
          onDismiss={() => setAccessError(null)}
        />
      ) : null}
      {/* ── HERO ── */}
      <section className="relative overflow-hidden pt-8 md:pt-16 pb-20">
        {/* Animated gradient orbs */}
        <div className="absolute top-20 right-0 w-96 h-96 bg-gradient-to-br from-[#0F3D5C]/10 to-[#00B4E5]/5 rounded-full blur-3xl -z-10 animate-pulse"></div>
        <div className="absolute top-40 -left-40 w-80 h-80 bg-gradient-to-br from-[#D4A574]/8 to-transparent rounded-full blur-3xl -z-10"></div>

        <div className="mx-auto max-w-7xl px-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16 items-center">
            {/* Left Content */}
            <div className="space-y-8">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#b8d0df] bg-[#eaf6fb] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#123f5f]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#164f70]"></span>
                Sangguniang Kabataan · Barangay Pico
              </div>
              
              <h1 className="text-4xl md:text-7xl font-black leading-[1.1] tracking-tight text-[#0F3D5C]">
                A Legacy of{" "}
                <span className="italic text-yellow-500">Service</span>{" "}
                to Pico
              </h1>
              
              <p className="text-xl text-[#555555] leading-relaxed max-w-2xl">
                Empowering Barangay Pico youth scholars with scholarship tracking, and accessible multilingual support in one unified portal.
              </p>
              
              <div className="flex flex-wrap items-center gap-4 pt-4">
                <HeroCtaButton
                  hasCurrentApplication={
                    hasCurrentSkeapApplication ||
                    (hasInitialHeroState && initialHeroState.hasActiveOrPendingApplication)
                  }
                  isLoading={isHeroCtaLoading}
                  isPastGrantee={initialHeroState.isPastGrantee && hasInitialHeroState}
                  isEligiblePastGrantee={initialHeroState.isEligiblePastGrantee && hasInitialHeroState}
                  isApplicationOpen={initialHeroState.isApplicationOpen}
                  outcome={initialHeroState.outcome}
                  age={initialHeroState.age}
                  helpdeskHref={helpdeskHref}
                />
                {!isHeroCtaLoading &&
                initialHeroState.isEligiblePastGrantee &&
                initialHeroState.isApplicationOpen &&
                hasInitialHeroState ? (
                  <Link
                    href={helpdeskHref}
                    className="basis-full text-xs text-slate-500 hover:text-slate-700"
                  >
                    Have questions about your previous grant? Contact Helpdesk
                  </Link>
                ) : !isHeroCtaLoading &&
                  (!initialHeroState.isPastGrantee || !hasInitialHeroState) ? (
                  <Link
                    href={hasPendingKkProfilingApplication
                      ? "/applications"
                      : user?.role === "YOUTH"
                      ? "/youth-dashboard/inquiries"
                      : "/grantee-dashboard/inquiries"}
                    className="inline-flex min-h-12 w-[232px] items-center justify-center rounded-2xl border-2 border-[#0F3D5C]/30 bg-transparent px-6 py-3 font-semibold text-[#0F3D5C] transition-all duration-300 hover:border-[#0F3D5C] hover:bg-[#0F3D5C]/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D5C] focus-visible:ring-offset-2"
                  >
                    {hasPendingKkProfilingApplication ? "Manage Applications" : "Contact Helpdesk"}
                  </Link>
                ) : null}
              </div>
              {/* Stats row */}
              <div className="mt-8 grid grid-cols-3 gap-6 max-w-md text-sm">
                <div className="text-center">
                  <div className="text-2xl font-extrabold text-[#0F3D5C]">
                    {loadingMetrics ? "..." : approvedKkProfileCount !== null ? approvedKkProfileCount.toLocaleString() : "N/A"}
                  </div>
                  <div className="text-xs text-[#555555] uppercase tracking-wider mt-1">Approved KK profiles</div>
                </div>
                <div className="text-center">
                  <div className="text-2xl font-extrabold text-[#0F3D5C]">
                    {loadingMetrics ? "..." : activeScholarCount !== null ? activeScholarCount.toLocaleString() : "N/A"}
                  </div>
                  <div className="text-xs text-[#555555] uppercase tracking-wider mt-1">Active scholars</div>
                </div>
                <div className="text-center">
                  <div className="text-2xl font-extrabold text-[#0F3D5C]">24h</div>
                  <div className="text-xs text-[#555555] uppercase tracking-wider mt-1">Helpdesk response</div>
                </div>
              </div>
            </div>

            {/* Right Visual — Barangay Hall illustration */}
              <div className="relative h-96 md:h-[480px] w-full hidden lg:flex items-center justify-center">
                
                {/* Main card frame */}
                  <div className="relative w-full h-full rounded-3xl bg-gradient-to-br from-[#EEF3F8] to-[#E3ECF5] overflow-visible shadow-xl border border-white/60">
                    <div
                      className={`absolute inset-0 z-10 h-full w-full overflow-hidden rounded-3xl ${
                        isCustomImage ? "p-0" : "p-3 sm:p-4"
                      }`}
                    >
                      <img
                        src={heroImageSrc}
                        alt="Pico Barangay Hall"
                        className={
                          isCustomImage
                            ? "relative z-10 w-full h-full object-cover object-[center_20%] opacity-100"
                            : "w-full h-full object-contain opacity-100 select-none pointer-events-none"
                        }
                        style={
                          isCustomImage
                            ? undefined
                            : {
                                transform: "translateY(-31.5%) scale(2.05)",
                                transformOrigin: "center center",
                              }
                        }
                        onError={() => {
                          if (initialHeroImageUrl && isCustomImage) {
                            setFailedHeroImageUrl(initialHeroImageUrl);
                          }
                        }}
                      />
                    </div>
                    
                    {/* Subtle grid pattern background */}
                    <div className="pointer-events-none absolute inset-0 z-0 opacity-[0.08]" style={{
                      backgroundImage: `radial-gradient(#0F3D5C 1.5px, transparent 1.5px)`,
                      backgroundSize: '20px 20px'
                    }}></div>

                    {/* Soft sky gradient at top */}
                    <div className="pointer-events-none absolute top-0 left-0 right-0 z-0 h-2/3 bg-gradient-to-b from-[#B8D8F0]/30 to-transparent rounded-t-3xl"></div>

                  {/* Top-right badge — slightly outside frame */}
                  <div className="absolute -top-4 -right-6 z-20 flex items-center gap-3 bg-white rounded-2xl px-4 py-3 shadow-xl border border-slate-100">
                    <div className="w-8 h-8 rounded-full bg-[#0F3D5C] flex items-center justify-center">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                        <circle cx="9" cy="7" r="4" />
                        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                      </svg>
                    </div>
                    <div>
                      <p className="text-xs font-black text-[#0F3D5C] leading-tight">Join your community</p>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 leading-tight">Register to get started</p>
                    </div>
                  </div>

                  {/* Bottom-left badge — slightly outside frame */}
                  <div className="absolute -bottom-4 -left-6 z-20 bg-[#0F3D5C] rounded-2xl px-4 py-3 shadow-xl max-w-[210px]">
                    <div className="flex items-center gap-2 mb-1">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#86efac" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                        <polyline points="9 22 9 12 15 12 15 22" />
                      </svg>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-300">Barangay Pico</p>
                    </div>
                    <p className="text-xs font-bold text-white leading-snug">
                      La Trinidad, <span className="text-amber-400">Benguet</span>
                    </p>
                  </div>

                </div>
              </div>
          </div>
        </div>
      </section>

      {/* ── DIVIDER ── */}
      <div className="mx-auto max-w-7xl px-6">
        <div className="h-px bg-gradient-to-r from-transparent via-[#0F3D5C]/20 to-transparent"></div>
      </div>

      {/* ── SKEAP APPLICATION PROCESS ── */}
      <section id="programs" className="w-full bg-slate-50 px-6 py-16 lg:px-12">
        {/* Top Section: Timeline Process */}
        <div className="mx-auto mb-20 max-w-6xl">
          <div className="mb-2 text-xs font-semibold uppercase tracking-widest text-[#245b7a]">
            OFFICIAL YOUTH REGISTRY & SCHOLARSHIP PORTAL
          </div>
          <h2 className="mb-3 text-3xl font-extrabold tracking-tight text-slate-900 lg:text-4xl">
            Your Gateway to Barangay Pico Youth Services
          </h2>
          <p className="mb-16 max-w-xl text-sm text-slate-600 lg:text-base">
            Join the official Katipunan ng Kabataan registry to secure your local residency, access community support, and apply for the SKEAP scholarship grant.
          </p>

          {/* Timeline Grid with Dotted Line */}
          <div className="relative">
            {/* Connecting dashed line for desktop */}
            <div className="absolute left-12 right-12 top-6 z-0 hidden border-t-2 border-dashed border-slate-300 md:block" />

            <div className="relative z-10 grid grid-cols-1 gap-10 md:grid-cols-3">
              {/* Step 1 */}
              <div className="flex flex-col items-start rounded-2xl border border-slate-100 bg-white/60 p-6 shadow-sm md:border-none md:bg-transparent md:p-0 md:shadow-none">
                <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-full border border-cyan-200 bg-cyan-50 text-cyan-700 shadow-sm">
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                </div>
                <h3 className="mb-2 text-lg font-bold text-slate-900">Step 1: Create Account</h3>
                <p className="text-sm leading-relaxed text-slate-600">Register your secure SKonnect login credentials.</p>
              </div>

              {/* Step 2 */}
              <div className="flex flex-col items-start rounded-2xl border border-slate-100 bg-white/60 p-6 shadow-sm md:border-none md:bg-transparent md:p-0 md:shadow-none">
                <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-700 shadow-sm">
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <h3 className="mb-2 text-lg font-bold text-slate-900">Step 2: KK Profiling</h3>
                <p className="text-sm leading-relaxed text-slate-600">Submit your residency details to join the official youth registry.</p>
              </div>

              {/* Step 3 */}
              <div className="flex flex-col items-start rounded-2xl border border-slate-100 bg-white/60 p-6 shadow-sm md:border-none md:bg-transparent md:p-0 md:shadow-none">
                <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 shadow-sm">
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <h3 className="mb-2 text-lg font-bold text-slate-900">Step 3: Access Services</h3>
                <p className="text-sm leading-relaxed text-slate-600">Unlock the AI Helpdesk and submit your SKEAP scholarship application directly from your dashboard.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Section: Dark Navy Container with Embedded White Card */}
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 rounded-3xl bg-[#0b1d3a] px-8 py-12 text-white shadow-xl lg:grid-cols-2 lg:px-16 lg:py-16">
          {/* Left Info Column */}
          <div>
            <span className="text-xs font-bold uppercase tracking-widest text-cyan-400">
              YOUR OFFICIAL REGISTRATION GATEWAY
            </span>
            <h2 className="mt-2 mb-4 text-3xl font-extrabold tracking-tight text-white">
              Katipunan ng Kabataan (KK) Profiling
            </h2>
            <p className="text-sm leading-relaxed text-slate-300 lg:text-base">
              Join the official youth registry of Barangay Pico. Completing your profile verifies your local residency, grants you access to barangay youth services, and unlocks eligibility for the optional SKEAP scholarship.
            </p>
          </div>

          {/* Right White Card Column */}
          <div className="flex flex-col justify-between rounded-2xl bg-white p-6 text-slate-900 shadow-2xl lg:p-8">
            <div>
              <div className="mb-5">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-slate-400">
                  Why It Matters
                </h3>
                <ul className="space-y-2 text-sm text-slate-600">
                  <li className="flex items-start gap-2">
                    <svg className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                    </svg>
                    <span>Identify and document barangay youth demographics.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <svg className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                    </svg>
                    <span>Inform SK programs and local youth policies.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <svg className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                    </svg>
                    <span>Update the NYC National Youth Database.</span>
                  </li>
                </ul>
              </div>

              <hr className="mb-5 border-slate-100" />

              <div className="mb-6">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-slate-400">
                  What You Need
                </h3>
                <ul className="space-y-3 text-sm text-slate-700">
                  <li className="flex items-start gap-2">
                    <svg className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M8 3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V8l-5-5H8z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M14 3v5h5M8 13h8M8 17h8" />
                    </svg>
                    <span><strong>Valid ID</strong></span>
                  </li>
                  <li className="flex items-start gap-2">
                    <svg className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M8 3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V8l-5-5H8z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M14 3v5h5M8 13h8M8 17h8" />
                    </svg>
                    <span>
                      <strong>Certificate of Residency</strong>
                      <br />
                      <span className="text-xs text-slate-500">
                        Must state you have lived in Barangay Pico for at least 6 months.
                      </span>
                    </span>
                  </li>
                </ul>
              </div>
            </div>
            {hasInitialHeroState &&
            initialHeroState.isPastGrantee &&
            initialHeroState.isEligiblePastGrantee ? (
              initialHeroState.isApplicationOpen ? (
                <Link
                  href="/programs/skeap"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0b1d3a] px-6 py-3 text-sm font-medium text-white shadow-md transition-colors duration-200 hover:bg-[#132d56]"
                >
                  Reapply Now <span aria-hidden="true">→</span>
                </Link>
              ) : (
                <div className="w-full">
                  <span
                    aria-disabled="true"
                    className="inline-flex w-full items-center justify-center rounded-xl bg-slate-200 px-6 py-3 text-sm font-semibold text-slate-500"
                  >
                    Applications Closed
                  </span>
                  <p role="status" className="mt-2 text-center text-xs text-slate-500">
                    {initialHeroState.nextScheduleHint}
                  </p>
                </div>
              )
            ) : (
              <button
                type="button"
                onClick={() =>
                  void handleStartKkProfiling({
                    onUnauthenticated: () => setShowKkAccountRequiredModal(true),
                  })
                }
                disabled={authLoading}
                className="group inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0b1d3a] px-6 py-3 text-sm font-medium text-white shadow-md transition-colors duration-200 hover:bg-[#132d56] disabled:cursor-wait disabled:opacity-70"
              >
                {user?.kkStatus === "APPROVED" ? "View KK Profile" : "Start KK Profiling"}
                <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </section>

      <OrdinancesSection />

      {/* ── CLOSING CTA ── */}
      <section className="relative py-24 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-[#0F3D5C] via-[#0D2E47] to-[#051D32] -z-10"></div>
        <div className="absolute top-0 right-0 w-96 h-96 bg-[#00B4E5]/10 rounded-full blur-3xl -z-10"></div>
        <div className="absolute bottom-0 left-0 w-96 h-96 bg-[#D4A574]/5 rounded-full blur-3xl -z-10"></div>

        <div className="mx-auto max-w-7xl px-6 text-center">
          <h2 className="text-5xl md:text-6xl font-black leading-tight text-[#0B2545] mb-6">
            Secure your educational assistance today.
          </h2>
          <p className="text-xl text-slate-700 max-w-2xl mx-auto mb-10 leading-relaxed">
            Sign up once. Track your scholarship requirements and receive immediate updates on your grant status.
          </p>
          <button
            type="button"
            onClick={() => void handleStartKkProfiling()}
            disabled={authLoading}
            className="inline-flex items-center gap-2 px-10 py-4 bg-white text-[#0F3D5C] font-bold rounded-xl shadow-2xl hover:shadow-3xl transition-all duration-300 hover:scale-105 active:scale-95"
          >
            Get started
            <span>→</span>
          </button>
        </div>
      </section>

      {/* ── FOOTER ── */}
      <footer className="bg-gradient-to-r from-[#0F3D5C] to-[#0D2E47] text-white border-t border-white/10">
        <div className="mx-auto max-w-7xl px-6 py-12">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8 pb-8 border-b border-white/10">
            <div>
              <div className="flex items-center gap-2 mb-4">
                <SkLogo className="h-10 w-10" />
                <span className="font-bold text-lg">SKonnect</span>
              </div>
              <p className="text-sm text-white/70 leading-6">
                Official Scholarship Management Portal<br/>
                for Barangay Pico
              </p>
            </div>
            <div>
              <h4 className="font-bold text-sm mb-3 uppercase tracking-wider">Links</h4>
              <ul className="space-y-2">
                <li><Link href="/" onClick={handleFooterHomeClick} className="text-xs text-slate-400 hover:text-white transition-colors">Home</Link></li>
                <li><Link href="/about" className="text-xs text-slate-400 hover:text-white transition-colors">About</Link></li>
                <li><Link href="/applications" className="text-xs text-slate-400 hover:text-white transition-colors">Applications</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="font-bold text-sm mb-3 uppercase tracking-wider">Address</h4>
              <p className="text-sm text-white/70">
                JC-214 Km. 5, Pico<br/>
                La Trinidad, Benguet<br/>
                Philippines
              </p>
            </div>
            <div>
              <h4 className="font-bold text-sm mb-3 uppercase tracking-wider">Contact</h4>
              <div className="flex flex-col gap-2 text-sm text-white/70">
                <a
                  href="https://mail.google.com/mail/?view=cm&fs=1&to=skbarangaypico@gmail.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-white hover:text-[#E2E8F0]"
                >
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/10">
                    <Mail className="h-4 w-4" />
                  </span>
                  Gmail
                </a>
                <a href="https://www.facebook.com/skbarangay.pico" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-white hover:text-[#E2E8F0]">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-xs font-black">f</span>
                  Facebook
                </a>
              </div>
            </div>
          </div>
          <div className="flex flex-col md:flex-row items-center justify-between text-xs text-white/60">
            <span>© 2026 Sangguniang Kabataan — Barangay Pico</span>
            <span>SKonnect Youth Services Portal</span>
          </div>
        </div>
      </footer>
      <AccountRequiredModal
        open={showKkAccountRequiredModal}
        title="Account Required"
        description="Register a secure SKonnect account to submit your Katipunan ng Kabataan profile and join the official youth registry."
        nextPath="/programs/kk-profiling"
        onClose={() => setShowKkAccountRequiredModal(false)}
      />
      {kkProfilingStatusModal}
    </div>
  );
}
