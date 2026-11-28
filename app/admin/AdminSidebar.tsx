"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Role } from "@prisma/client";
import { AlertTriangle, Archive, BadgeCheck, Banknote, CalendarClock, ClipboardList, Clock, Database, Download, FileCheck, FileText, GraduationCap, History, Inbox, LayoutDashboard, Menu, Radio, Settings, UserX, UsersRound, X } from "lucide-react";
import AdminSidebarBrand from "./AdminSidebarBrand";
import { SignOutButton } from "@/app/components/SignOutButton";
import { Avatar } from "@/components/ui/Avatar";
import { parseApiJson } from "@/lib/parse-api-json";

type SessionUser = {
  fullName?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
};

function toTitleCase(value: string) {
  return value
    .toLowerCase()
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function deriveDisplayName(fullName?: string | null, email?: string | null) {
  const normalizedFullName = (fullName || "").trim();
  if (normalizedFullName && !normalizedFullName.includes("@")) {
    return normalizedFullName;
  }

  const localPart = (email || "").split("@")[0]?.trim();
  if (!localPart) {
    return "Admin account";
  }

  const cleaned = localPart
    .replace(/[._-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\d+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return "Admin account";
  }

  return toTitleCase(cleaned);
}

function getBadgeClassName() {
  return "bg-rose-600 text-white font-bold shadow-sm ring-2 ring-white";
}

interface AdminSidebarProps {
  openInquiryCount: number;
  skeapApplicationCount: number;
  pendingDocumentCount: number;
  profilingRegistrationCount: number;
  newGranteesToday: number;
  approvedMemberCount: number;
  exitClearanceCount: number;
  userRole: Role;
}

interface SidebarCounts {
  openInquiryCount: number;
  skeapApplicationCount: number;
  waitlistCount: number;
  pendingDocumentCount: number;
  profilingRegistrationCount: number;
  pendingProfilingRegistrationCount: number;
  resubmittedProfilingRegistrationCount: number;
  newGranteeCount: number;
  graduatedGranteeCount: number;
  approvedMemberCount: number;
  exitClearanceCount: number;
}

const GRANTEES_LAST_VIEWED_KEY = "admin-grantees-last-viewed";
const GRADUATED_GRANTEES_LAST_VIEWED_KEY = "admin-graduated-grantees-last-viewed";
const WAITLIST_LAST_SEEN_KEY = "skonnect_waitlist_last_seen";
const BADGE_SECTIONS = [
  { href: "/admin/inquiries", countKey: "openInquiryCount", cookie: "admin-inquiries-last-viewed" },
  { href: "/admin/skeap-applications", countKey: "skeapApplicationCount", cookie: "admin-skeap-applications-last-viewed" },
  { href: "/admin/grantee-submissions", countKey: "pendingDocumentCount", cookie: "admin-submissions-last-viewed" },
  { href: "/admin/kk-profiling", countKey: "profilingRegistrationCount", cookie: "admin-kk-profiling-last-viewed" },
  { href: "/admin/grantees", countKey: "newGranteeCount", cookie: "admin-grantees-last-viewed" },
  { href: "/admin/grantees/records", countKey: "graduatedGranteeCount", cookie: "admin-graduated-grantees-last-viewed" },
  { href: "/admin/registry/masterlist", countKey: "approvedMemberCount", cookie: "admin-members-last-viewed" },
] as const;

const ROOT_OVERVIEW_HREFS = new Set(["/admin", "/admin/dashboard", "/system-admin"]);

function cleanPath(path: string) {
  return path.split("?")[0].replace(/\/+$/, "") || "/";
}

function isSidebarItemActive(pathname: string, href: string) {
  const cleanHref = cleanPath(href);
  const cleanCurrentPath = cleanPath(pathname);
  if (ROOT_OVERVIEW_HREFS.has(cleanHref)) {
    return cleanCurrentPath === cleanHref;
  }

  const matchesSection =
    cleanCurrentPath === cleanHref || cleanCurrentPath.startsWith(`${cleanHref}/`);
  if (!matchesSection) return false;

  return !(
    (cleanHref === "/admin/grantees" && cleanCurrentPath.startsWith("/admin/grantees/records")) ||
    (cleanHref === "/admin/members" && cleanCurrentPath.startsWith("/admin/members/records"))
  );
}

export default function AdminSidebar({
  openInquiryCount,
  skeapApplicationCount,
  pendingDocumentCount,
  profilingRegistrationCount,
  newGranteesToday,
  approvedMemberCount,
  exitClearanceCount,
  userRole,
}: AdminSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [liveCounts, setLiveCounts] = useState<SidebarCounts>({
    openInquiryCount,
    skeapApplicationCount,
    waitlistCount: 0,
    pendingDocumentCount,
    profilingRegistrationCount,
    pendingProfilingRegistrationCount: 0,
    resubmittedProfilingRegistrationCount: 0,
    newGranteeCount: newGranteesToday,
    graduatedGranteeCount: 0,
    approvedMemberCount,
    exitClearanceCount,
  });
  const countsRequest = useRef(false);
  const refreshAfterCurrentRequest = useRef(false);
  const displayName = useMemo(
    () => deriveDisplayName(sessionUser?.fullName, sessionUser?.email),
    [sessionUser?.fullName, sessionUser?.email]
  );

  const setSectionViewedTimestamp = useCallback((href: string) => {
    const section = BADGE_SECTIONS.find((candidate) => candidate.href === href);
    if (!section) return null;

    const viewedAt = new Date().toISOString();
    document.cookie = `${section.cookie}=${encodeURIComponent(viewedAt)}; Path=/; Max-Age=31536000; SameSite=Lax`;
    if (section.countKey === "newGranteeCount") {
      window.localStorage.setItem(GRANTEES_LAST_VIEWED_KEY, viewedAt);
    } else if (section.countKey === "graduatedGranteeCount") {
      window.localStorage.setItem(GRADUATED_GRANTEES_LAST_VIEWED_KEY, viewedAt);
    }
    return section;
  }, []);

  const markSectionViewed = useCallback((href: string) => {
    const section = setSectionViewedTimestamp(href);
    if (!section) return;
    setLiveCounts((current) => ({ ...current, [section.countKey]: 0 }));
  }, [setSectionViewedTimestamp]);

  const markWaitlistViewed = useCallback(() => {
    window.localStorage.setItem(WAITLIST_LAST_SEEN_KEY, new Date().toISOString());
    setLiveCounts((current) => ({ ...current, waitlistCount: 0 }));
    window.dispatchEvent(new Event("admin-waitlist-updated"));
  }, []);

  useEffect(() => {
    let mounted = true;
    let controller: AbortController | null = null;

    const activeBadgeSection = BADGE_SECTIONS.find((section) =>
      isSidebarItemActive(pathname, section.href)
    );
    if (activeBadgeSection) setSectionViewedTimestamp(activeBadgeSection.href);

    async function refreshCounts() {
      if (!mounted || document.visibilityState !== "visible") return;
      if (countsRequest.current) {
        refreshAfterCurrentRequest.current = true;
        return;
      }
      countsRequest.current = true;
      controller = new AbortController();

      try {
        const granteesLastViewed = window.localStorage.getItem(GRANTEES_LAST_VIEWED_KEY);
        const graduatedGranteesLastViewed = window.localStorage.getItem(
          GRADUATED_GRANTEES_LAST_VIEWED_KEY,
        );
        const queryParams = new URLSearchParams();
        if (granteesLastViewed) queryParams.set("granteesLastViewed", granteesLastViewed);
        if (graduatedGranteesLastViewed) {
          queryParams.set("graduatedGranteesLastViewed", graduatedGranteesLastViewed);
        }
        const storedWaitlistLastSeen = window.localStorage.getItem(WAITLIST_LAST_SEEN_KEY);
        const waitlistLastSeen =
          storedWaitlistLastSeen &&
          !Number.isNaN(new Date(storedWaitlistLastSeen).getTime())
            ? storedWaitlistLastSeen
            : new Date().toISOString();
        if (waitlistLastSeen !== storedWaitlistLastSeen) {
          window.localStorage.setItem(WAITLIST_LAST_SEEN_KEY, waitlistLastSeen);
        }
        queryParams.set("waitlistSince", waitlistLastSeen);
        const query = queryParams.size ? `?${queryParams.toString()}` : "";
        const requestedWaitlistSince = waitlistLastSeen;
        const response = await fetch(`/api/admin/sidebar-counts${query}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const responsePath = response.url ? new URL(response.url).pathname : "";
        if (response.status === 401 || response.redirected || responsePath === "/login") {
          const next = `${window.location.pathname}${window.location.search}`;
          router.replace(`/login?reason=session_expired&next=${encodeURIComponent(next)}`);
          return;
        }
        const data = await parseApiJson<{ counts?: SidebarCounts; error?: string }>(
          response,
          "/api/admin/sidebar-counts",
        );
        if (!response.ok) throw new Error(data?.error || "Unable to refresh sidebar counts.");
        if (
          mounted &&
          data?.counts &&
          Object.values(data.counts).every((count) => Number.isInteger(count))
        ) {
          const refreshedCounts = data.counts as SidebarCounts;
          const waitlistLastSeenIsCurrent =
            window.localStorage.getItem(WAITLIST_LAST_SEEN_KEY) === requestedWaitlistSince;
          setLiveCounts((current) => ({
            ...refreshedCounts,
            waitlistCount: waitlistLastSeenIsCurrent
              ? refreshedCounts.waitlistCount
              : current.waitlistCount,
          }));
        }
      } catch (error) {
        if (mounted && !controller.signal.aborted) {
          console.error("Failed to refresh admin sidebar counts:", error);
        }
      } finally {
        countsRequest.current = false;
        if (mounted && refreshAfterCurrentRequest.current) {
          refreshAfterCurrentRequest.current = false;
          void refreshCounts();
        }
      }
    }

    const interval = window.setInterval(refreshCounts, 15_000);
    const handleFocus = () => void refreshCounts();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") void refreshCounts();
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("admin-inquiries-updated", handleFocus);
    window.addEventListener("admin-submissions-updated", handleFocus);
    window.addEventListener("admin-graduates-updated", handleFocus);
    window.addEventListener("admin-waitlist-updated", handleFocus);
    const handleKKProfilingViewed = () => markSectionViewed("/admin/kk-profiling");
    window.addEventListener("admin-kk-profiling-viewed", handleKKProfilingViewed);
    void refreshCounts();

    return () => {
      mounted = false;
      controller?.abort();
      countsRequest.current = false;
      refreshAfterCurrentRequest.current = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("admin-inquiries-updated", handleFocus);
      window.removeEventListener("admin-submissions-updated", handleFocus);
      window.removeEventListener("admin-graduates-updated", handleFocus);
      window.removeEventListener("admin-waitlist-updated", handleFocus);
      window.removeEventListener("admin-kk-profiling-viewed", handleKKProfilingViewed);
    };
  }, [markSectionViewed, pathname, router, setSectionViewedTimestamp]);

  useEffect(() => {
    if (cleanPath(pathname) !== "/admin/skeap-waitlist") return;
    const timer = window.setTimeout(markWaitlistViewed, 0);
    return () => window.clearTimeout(timer);
  }, [markWaitlistViewed, pathname]);

  useEffect(() => {
    let mounted = true;
    let profileRequest: AbortController | null = null;

    async function fetchSessionProfile() {
      const controller = new AbortController();
      profileRequest = controller;

      try {
        const response = await fetch("/api/session", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;

        const data = await response.json();
        if (!mounted || controller.signal.aborted) return;

        setSessionUser(data?.user ?? null);
      } catch {
        if (mounted && !controller.signal.aborted) setSessionUser(null);
      }
    }

    function handleProfileUpdated(event: Event) {
      const updatedUser = (event as CustomEvent<SessionUser>).detail;
      if (!mounted || !updatedUser) return;
      profileRequest?.abort();
      setSessionUser((current) => ({ ...current, ...updatedUser }));
    }

    window.addEventListener("admin-profile-updated", handleProfileUpdated);
    fetchSessionProfile();

    return () => {
      mounted = false;
      profileRequest?.abort();
      window.removeEventListener("admin-profile-updated", handleProfileUpdated);
    };
  }, []);

  const sidebarSections = [
    {
      title: "Overview",
      items: [
        {
          label: "Dashboard",
          href: userRole === "SUPER_ADMIN" ? "/system-admin" : "/admin",
          icon: LayoutDashboard,
        },
      ],
    },
    {
      title: "KK Youth Registry",
      items: [
        { label: "All Profiled Youth", href: "/admin/registry/masterlist", icon: UsersRound, badge: liveCounts.approvedMemberCount },
        { label: "KK Profiled Youth", href: "/admin/registry/regular", icon: BadgeCheck },
        { label: "Profiling Applications", href: "/admin/kk-profiling", icon: ClipboardList, badge: liveCounts.profilingRegistrationCount },
        { label: "Archived KK Youth", href: "/admin/members/records", icon: Archive },
      ],
    },
    {
      title: "SKEAP Management",
      items: [
        { label: "Active Grantees", href: "/admin/grantees", icon: GraduationCap, badge: liveCounts.newGranteeCount },
        { label: "SKEAP Applications", href: "/admin/skeap-applications", icon: FileText, badge: liveCounts.skeapApplicationCount },
        { label: "Waitlist", href: "/admin/skeap-waitlist", icon: Clock, badge: liveCounts.waitlistCount },
        { label: "Grantee Submissions", href: "/admin/grantee-submissions", icon: FileCheck, badge: liveCounts.pendingDocumentCount },
        { label: "Term Schedules", href: "/admin/term-schedules", icon: CalendarClock },
        { label: "Non-Compliant", href: "/admin/skeap/non-compliant", icon: AlertTriangle },
        { label: "Revoked Grantees", href: "/admin/skeap/revoked", icon: UserX },
        { label: "Exit Clearances", href: "/admin/exit-clearances", icon: FileCheck, badge: liveCounts.exitClearanceCount },
        { label: "Graduated Scholars", href: "/admin/grantees/records", icon: History, badge: liveCounts.graduatedGranteeCount },
      ],
    },
    {
      title: "Finance",
      items: [
        { label: "Accounting", href: "/admin/accounting", icon: Banknote },
      ],
    },
    {
      title: "Reports",
      items: [
        { label: "Generate Reports", href: "/admin/reports", icon: Download },
      ],
    },
    {
      title: "Communication",
      items: [
        { label: "Broadcast", href: "/admin/broadcast", icon: Radio },
        { label: "Inquiries", href: "/admin/inquiries", icon: Inbox, badge: liveCounts.openInquiryCount },
      ],
    },
    ...(userRole === "SUPER_ADMIN"
      ? [{
          title: "AI Assistant",
          items: [
            { label: "Knowledge Base", href: "/system-admin/knowledge-base", icon: Database },
          ],
        }]
      : []),
    {
      title: "System",
      items: [
        { label: "Settings", href: "/admin/settings", icon: Settings },
      ],
    },
  ];
  const mobileLinks = sidebarSections.flatMap((section) => section.items);

  return (
    <>
      <div className="fixed inset-x-0 top-0 z-40 flex items-center gap-x-4 border-b border-slate-200 bg-white px-4 py-3 shadow-sm sm:gap-x-6 sm:px-6 xl:hidden">
        <button type="button" onClick={() => setMobileOpen(true)} className="-m-2.5 p-2.5 text-slate-700 hover:bg-slate-100" aria-label="Open navigation menu"><Menu aria-hidden="true" className="h-6 w-6" /></button>
        <div className="flex-1">
          <AdminSidebarBrand />
        </div>
      </div>
      <div
        className={`fixed inset-0 z-50 xl:hidden ${mobileOpen ? "pointer-events-auto" : "pointer-events-none"}`}
        aria-hidden={!mobileOpen}
      >
        <button
          type="button"
          className={`absolute inset-0 bg-slate-950/40 backdrop-blur-sm transition-opacity duration-300 ease-in-out ${
            mobileOpen ? "opacity-100" : "opacity-0"
          }`}
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          tabIndex={mobileOpen ? 0 : -1}
        />
        <aside
          className={`relative flex h-full w-[min(20rem,85vw)] flex-col overflow-y-auto bg-white p-4 shadow-2xl transition-transform duration-300 ease-in-out ${
            mobileOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between"><AdminSidebarBrand /><button type="button" onClick={() => setMobileOpen(false)} className="rounded-xl p-2 text-slate-500" aria-label="Close navigation menu" tabIndex={mobileOpen ? 0 : -1}><X className="h-5 w-5" /></button></div>
          <nav className="mt-6 flex flex-col gap-1">
            {mobileLinks.map((item) => {
              const isActive = isSidebarItemActive(pathname, item.href);
              const Icon = item.icon;
              const badgeCount = item.badge ?? 0;
              const targetHref =
                item.href === "/admin/kk-profiling" && badgeCount > 0
                  ? `${item.href}?status=${liveCounts.pendingProfilingRegistrationCount > 0 ? "pending" : "resubmitted"}`
                  : item.href;

              return (
                <Link
                  key={item.label}
                  href={targetHref}
                  onClick={() => {
                    markSectionViewed(item.href);
                    if (item.href === "/admin/skeap-waitlist") markWaitlistViewed();
                    setMobileOpen(false);
                  }}
                  tabIndex={mobileOpen ? 0 : -1}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex items-center gap-2.5 rounded-2xl border-l-4 px-3 py-2 text-sm transition ${
                    isActive
                      ? "border-cyan-500 bg-cyan-50/80 font-semibold text-cyan-700"
                      : "border-transparent text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? "text-cyan-600" : "text-slate-400"}`} />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {badgeCount > 0 ? (
                    <span
                      className={`ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums ${
                        getBadgeClassName()
                      }`}
                      aria-label={
                        item.href === "/admin/kk-profiling"
                          ? `${badgeCount} profiling applications need review`
                          : item.href === "/admin/grantees/records"
                            ? `${badgeCount} new graduated scholars`
                            : item.href === "/admin/skeap-waitlist"
                              ? `${badgeCount} active waitlist entries`
                          : undefined
                      }
                    >
                      {badgeCount > 99 ? "99+" : badgeCount}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </aside>
      </div>
    <aside className="hidden h-full w-[17rem] flex-shrink-0 flex-col justify-between border-r border-slate-200 bg-white p-4 xl:flex">
      <div className="flex flex-col gap-6 w-full">
        <AdminSidebarBrand />

        <nav className="hover-scrollbar flex max-h-[calc(100vh-220px)] flex-col gap-6 pr-2">
          {sidebarSections.map((section) => (
            <div key={section.title} className="flex flex-col gap-2">
              <span className="px-3 text-[10px] font-semibold uppercase tracking-[0.28em] text-slate-500">
                {section.title}
              </span>
              <div className="flex flex-col gap-1">
                {section.items.map((item) => {
                  const isActive = isSidebarItemActive(pathname, item.href);

                  const Icon = item.icon;
                  const badgeCount = item.badge ?? 0;
                  const targetHref =
                    item.href === "/admin/kk-profiling" && badgeCount > 0
                      ? `${item.href}?status=${liveCounts.pendingProfilingRegistrationCount > 0 ? "pending" : "resubmitted"}`
                      : item.href;

                  return (
                    <Link
                      key={item.label}
                      href={targetHref}
                      onClick={() => {
                        markSectionViewed(item.href);
                        if (item.href === "/admin/skeap-waitlist") markWaitlistViewed();
                      }}
                      aria-current={isActive ? "page" : undefined}
                      className={`group flex items-center gap-2.5 rounded-2xl border-l-4 px-3 py-2 text-sm transition ${
                        isActive
                          ? "border-cyan-500 bg-cyan-50/80 font-semibold text-cyan-700"
                          : "border-transparent text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${isActive ? "text-cyan-600" : "text-slate-400 group-hover:text-slate-600"}`} />
                      <span className="min-w-0 flex-1 truncate text-left">
                        {item.label}
                      </span>
                      {item.badge && item.badge > 0 &&
                      !(item.href === "/admin/grantees" && pathname.startsWith("/admin/grantees")) &&
                      !(item.href === "/admin/grantees/records" && pathname.startsWith("/admin/grantees/records")) &&
                      !(item.href === "/admin/kk-profiling" && pathname.startsWith("/admin/kk-profiling")) ? (
                        <span
                          className={`ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-center text-[11px] font-medium leading-none tabular-nums transition-colors duration-150 ${
                            getBadgeClassName()
                          }`}
                          aria-label={
                            item.href === "/admin/kk-profiling"
                              ? `${item.badge} profiling applications need review`
                              : item.href === "/admin/grantees/records"
                                ? `${item.badge} new graduated scholars`
                                : item.href === "/admin/skeap-waitlist"
                                  ? `${item.badge} active waitlist entries`
                              : undefined
                          }
                        >
                          {item.badge > 99 ? "99+" : item.badge}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="mt-auto border-t border-slate-200 pt-4">
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="flex items-center gap-3">
            <Avatar
              src={sessionUser?.avatarUrl}
              alt={sessionUser?.fullName || sessionUser?.email || "Admin account"}
              size={40}
              className="ring-2 ring-white"
            />

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900">
                {displayName}
              </p>
              <p className="truncate text-xs text-slate-500">{sessionUser?.email || "No email available"}</p>
            </div>

            <SignOutButton />
          </div>
        </div>
      </div>
    </aside>
    </>
  );
}
