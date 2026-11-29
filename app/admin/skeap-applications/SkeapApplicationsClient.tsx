"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, CheckCircle, CheckCircle2, ChevronLeft, ChevronRight, Clock, CornerUpLeft, Eye, FileCheck2, FileText, Loader2, RefreshCcw, RefreshCw, Search, Send, X, type LucideIcon } from "lucide-react";
import RejectApplicationModal from "./RejectApplicationModal";
import SkeapApplicationFormModal from "@/components/SkeapApplicationFormModal";
import { useSkeapApplicationPdfDownload } from "@/components/useSkeapApplicationPdfDownload";
import AdminPaginationControls from "../AdminPaginationControls";
import FloatingFeedback from "@/app/components/FloatingFeedback";
import AdminApplicationDocumentsModal from "@/components/admin/AdminApplicationDocumentsModal";
import {
  CORE_UPLOAD_KEYS,
  getLatestSkeapResubmissionUploadKeys,
  SKEAP_UPLOAD_KEY,
  SKEAP_UPLOAD_LABELS,
  SKEAP_UPLOAD_ORDER,
  type SkeapOcrNameStatus,
} from "@/lib/skeap-upload";
import { normalizeSkeapSchoolName } from "@/lib/skeap-school";
import { formatActivityTimestamp } from "@/lib/utils";
import { buildPhysicalVerificationNoticeBody } from "@/lib/skeap-physical-verification";
import type {
  AdminApplicationDocument,
  AdminApplicationDocumentsRecord,
} from "@/lib/admin-application-documents";

interface DocumentItem {
  id: string;
  label: string;
  type: string;
  previewUrl: string;
  verified: boolean;
  comment: string;
  isImage: boolean;
  fileName?: string;
  updated?: boolean;
  verificationStatus?: "AUTO_VERIFIED" | "PENDING_ADMIN_REVIEW";
  ocrNameStatus?: SkeapOcrNameStatus;
  ocrNameMessage?: string;
  status?: "Pending" | "Returned" | "Screened" | string;
}

interface ApplicationMessage {
  id: string;
  role: "admin" | "applicant";
  createdAt: string;
  text: string;
  eventType?: "RESUBMISSION";
  attachments?: AttachedFileNote[];
}

interface ApplicationCounts {
  pending: number;
  returned: number;
  physicalCtc: number;
  resubmitted?: number;
  withdrawn: number;
}

interface AttachedFileNote {
  fileId: string;
  documentLabel?: string;
  fileName: string;
  fileUrl: string;
  fileType: string;
  adminRemark: string;
  fileStatus?: "FLAGGED" | "REJECTED" | "PENDING" | string;
}

interface UploadGroup {
  key: string;
  label: string;
  name?: string;
  url: string;
  type: string;
  isImage: boolean;
  verified?: boolean;
  manualReview?: boolean;
  verificationStatus?: "AUTO_VERIFIED" | "PENDING_ADMIN_REVIEW";
  ocrNameStatus?: SkeapOcrNameStatus;
  ocrNameMessage?: string;
  adminRemark?: string;
  fileType?: string;
}

interface ApplicationRecord {
  id: string;
  applicantName: string;
  applicantEmail: string;
  applicantPhoneNumber: string;
  yearLevel: string;
  school: string;
  submittedAt: string;
  status: string;
  withdrawnAt?: string | null;
  withdrawalReason?: string | null;
  priorRevocation?: {
    revokedAt: string | null;
    reason: string | null;
  };
  banWatchlistMatch?: {
    id: string;
    fullName: string;
    revokedAt: string | null;
    reason: string | null;
  };
  documents: DocumentItem[];
  uploadGroups?: UploadGroup[];
  application?: {
    educationLevel?: string;
    currentCourse?: string;
    yearLevel?: string;
    gwa?: number | null;
    grades?: Array<{ subject?: string; grade?: string | number }>;
    applicantName?: string;
    permanentAddress?: string;
    dateOfBirth?: string;
    placeOfBirth?: string;
    age?: number;
    civilStatus?: string;
    gender?: string;
    fathersName?: string;
    fathersOccupation?: string;
    fathersContact?: string;
    mothersMaidenName?: string;
    mothersOccupation?: string;
    mothersContact?: string;
    contactNumber?: string;
    emailAddress?: string;
    registeredSKVoter?: string;
    totalFamilyMonthlyIncome?: string;
    physicalDocumentsConfirmed?: boolean;
    physicalVerificationDeadline?: string | null;
    photoFileUrl?: string;
    uploadedFiles?: unknown;
  };
  messages: ApplicationMessage[];
}

function toAdminApplicationDocumentsRecord(
  application: ApplicationRecord,
): AdminApplicationDocumentsRecord {
  const documentsByUrl = new Map(
    application.documents.map((document) => [document.previewUrl, document]),
  );
  const documents: AdminApplicationDocument[] = application.uploadGroups?.length
    ? application.uploadGroups
        .filter((group) => Boolean(group.url))
        .map((group) => {
          const matchingDocument = documentsByUrl.get(group.url);
          return {
            id: group.key,
            requirementLabel: group.label,
            fileName: group.name || group.label,
            fileUrl: group.url,
            mimeType: group.fileType ||
              (group.type.toLowerCase() === "pdf"
                ? "application/pdf"
                : group.isImage
                  ? "image/*"
                  : "application/octet-stream"),
            screeningStatus: matchingDocument?.status ??
              (group.verified
                ? "Screened"
                : group.manualReview
                  ? "Needs Admin Review"
                  : group.verificationStatus === "AUTO_VERIFIED"
                    ? "Auto-verified"
                    : "Pending review"),
            isImage: group.isImage,
            verified: Boolean(group.verified),
            verificationStatus: group.verificationStatus,
            ocrNameStatus: group.ocrNameStatus,
            ocrNameMessage: group.ocrNameMessage,
            manualReview: group.manualReview,
          };
        })
    : application.documents
        .filter((document) => Boolean(document.previewUrl))
        .map((document) => ({
          id: document.id,
          requirementLabel: document.label,
          fileName: document.fileName || document.label,
          fileUrl: document.previewUrl,
          mimeType: document.type.toLowerCase() === "pdf"
            ? "application/pdf"
            : document.isImage
              ? "image/*"
              : "application/octet-stream",
          screeningStatus: document.status ?? (document.verified ? "Screened" : "Pending review"),
          isImage: document.isImage,
          verified: document.verified,
          verificationStatus: document.verificationStatus,
          ocrNameStatus: document.ocrNameStatus,
          ocrNameMessage: document.ocrNameMessage,
        }));

  return {
    id: application.id,
    applicantName: application.applicantName,
    applicantEmail: application.applicantEmail,
    applicantPhoneNumber: application.applicantPhoneNumber,
    submittedAt: application.submittedAt,
    status: application.status,
    school: application.school,
    educationLevel: application.application?.educationLevel,
    currentCourse: application.application?.currentCourse,
    yearLevel: application.yearLevel,
    age: application.application?.age ?? null,
    documents,
    application: application.application,
  };
}

interface ApplicationMetricCardProps {
  label: string;
  value: number;
  subtitle: string;
  icon: LucideIcon;
  active: boolean;
  onClick: () => void;
}

function ApplicationMetricCard({ label, value, subtitle, icon: Icon, active, onClick }: ApplicationMetricCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`group relative flex w-full flex-col gap-2 overflow-hidden rounded-2xl border bg-white p-4 text-left shadow-[0_6px_24px_-6px_rgba(14,116,144,0.09)] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
        active
          ? "border-[1.5px] border-[#0a1f33]"
          : "border-slate-200/75 hover:border-slate-300"
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 58% 70% at 95% 5%, rgba(56, 189, 248, 0.16) 0%, rgba(103, 232, 249, 0.06) 42%, transparent 100%)",
        }}
      />
      <div className="relative z-10 flex min-w-0 items-center justify-between gap-2 sm:gap-3">
        <span className={`min-w-0 truncate text-[10px] font-bold uppercase tracking-widest ${active ? "text-[#0891b2]" : "text-slate-400"}`}>{label}</span>
        <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-transform duration-300 group-hover:scale-110 ${
          active
            ? "bg-[#0891b2] text-white shadow-[0_0_0_5px_rgba(8,145,178,0.10)]"
            : "border border-sky-100 bg-sky-50/90 text-cyan-600"
        }`}>
          <Icon className="w-4 h-4 shrink-0" />
        </div>
      </div>
      <div className="relative z-10">
        <h3 className="text-2xl font-extrabold tabular-nums leading-none tracking-tight text-slate-950">
          {value}
        </h3>
        <p className={`text-[11px] font-medium mt-1 ${active ? "text-slate-500" : "text-slate-400"}`}>{subtitle}</p>
      </div>
    </button>
  );
}

function getDocumentReviewStatus(doc: DocumentItem, reviewThread: ApplicationMessage[]) {
  if (doc.verified) return "Screened";
  if (doc.status === "Returned") return "Returned";

  const flaggedAttachment = reviewThread
    .flatMap((message) => message.attachments ?? [])
    .find((attachment) => {
      const isTargetedDocument =
        attachment.fileId === doc.id ||
        attachment.fileUrl === doc.previewUrl ||
        attachment.fileUrl?.includes(doc.label) ||
        attachment.fileName === doc.label;

      return (
        isTargetedDocument &&
        /flagged|returned|rejected/i.test(attachment.fileStatus ?? attachment.adminRemark ?? "")
      );
    });

  if (flaggedAttachment) return "Returned";
  return "Pending";
}

function normalizeApplicationStatus(status: string) {
  const normalized = (status || "").trim().toLowerCase();
  if (/withdraw/.test(normalized)) return "Withdrawn";
  if (/pre.?qual/.test(normalized)) return "Pre-qualified";
  if (/waitlist/.test(normalized)) return "Waitlisted";
  if (/resubm|resubmit|resubmitted/.test(normalized)) return "Resubmitted";
  if (/returned|correction|required|revise|revision/.test(normalized)) return "Returned";
  if (/approve|approved/.test(normalized)) return "Approved";
  if (/rejected/.test(normalized)) return "Rejected";
  if (/ineligible/.test(normalized)) return "Ineligible";
  if (/responded/.test(normalized)) return "Responded";
  return "Pending Review";
}

function matchesApplicationFilter(
  application: ApplicationRecord,
  filter: "pending" | "returned" | "physical-ctc" | "resubmitted" | "withdrawn",
) {
  const status = normalizeApplicationStatus(application.status);
  if (filter === "pending") return status === "Pending Review";
  if (filter === "returned") return status === "Returned";
  if (filter === "physical-ctc") return status === "Pre-qualified";
  if (filter === "resubmitted") return status === "Resubmitted";
  return status === "Withdrawn";
}

function getOcrGradeCheck(grades: unknown) {
  if (!Array.isArray(grades) || grades.length === 0) return "Pending Scan";

  const parsedGrades = grades.map((entry): boolean | null => {
    if (typeof entry !== "object" || entry === null || !("grade" in entry)) return null;
    const rawGrade = entry.grade;
    if (typeof rawGrade !== "string" && typeof rawGrade !== "number") return null;
    const normalized = String(rawGrade).trim().toUpperCase();
    if (!normalized) return null;
    if (/^(F|FAIL|FAILED|FAILURE|DRP|DROP|DROPPED|INC|INCOMPLETE)$/.test(normalized)) {
      return true;
    }

    const value = Number(normalized);
    if (!Number.isFinite(value)) return null;
    if ((value >= 1 && value <= 5 && value > 3.01) || (value >= 50 && value < 75)) {
      return true;
    }
    if ((value >= 1 && value <= 3.01) || (value >= 75 && value <= 100)) {
      return false;
    }
    return null;
  });

  if (parsedGrades.length === 0 || parsedGrades.some((grade) => grade === null)) return "Pending Scan";
  return parsedGrades.some(Boolean) ? "Failing Grade Flagged" : "No Failing Grades";
}

function getDigitallyScreenedCount(application: ApplicationRecord) {
  return CORE_UPLOAD_KEYS.filter((key) => {
    const group = application.uploadGroups?.find((item) => item.key === key);
    if (group?.verified !== undefined) return group.verified;
    const document = application.documents.find(
      (item) => item.id === key || areDocumentLabelsEquivalent(item.label, SKEAP_UPLOAD_LABELS[key])
    );
    return document?.verified ?? false;
  }).length;
}

function getQueueStatusLabel(status: string) {
  const normalized = normalizeApplicationStatus(status);
  return normalized === "Pre-qualified" ? "For Physical CTC" : normalized;
}

function getQueueStatusBadgeClass(status: string) {
  const normalized = normalizeApplicationStatus(status);
  if (normalized === "Approved") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (normalized === "Rejected" || normalized === "Ineligible") return "border-rose-200 bg-rose-50 text-rose-700";
  if (normalized === "Waitlisted" || normalized === "Pre-qualified") return "border-amber-200 bg-amber-50 text-amber-700";
  if (normalized === "Resubmitted") return "border-blue-200 bg-blue-50 text-blue-700";
  if (normalized === "Withdrawn") return "border-slate-200 bg-slate-100 text-slate-600";
  if (normalized === "Returned") return "border-amber-200 bg-amber-50 text-amber-700";
  return "border-slate-200 bg-slate-100 text-slate-700";
}

function getApplicantInitials(name: string) {
  const nameParts = name.trim().split(/\s+/).filter(Boolean);
  if (nameParts.length === 0) return "NA";
  if (nameParts.length === 1) return nameParts[0].slice(0, 2).toUpperCase();
  return `${nameParts[0][0]}${nameParts[nameParts.length - 1][0]}`.toUpperCase();
}

function formatQueueDate(dateString: string) {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return dateString;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function QueueItemSkeleton() {
  return (
    <div aria-hidden="true" className="flex w-full animate-pulse items-center gap-3 rounded-lg p-3">
      <div className="h-9 w-9 shrink-0 rounded-full border border-slate-200 bg-slate-100" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="h-4 w-3/5 rounded bg-slate-200" />
        <div className="h-3 w-4/5 rounded bg-slate-100" />
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <div className="h-3 w-10 rounded bg-slate-100" />
        <div className="h-3 w-8 rounded bg-slate-100" />
      </div>
    </div>
  );
}

function formatDate(dateString: string) {
  try {
    return new Date(dateString).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  } catch {
    return dateString;
  }
}

function extractUrls(text: string) {
  const urlRegex = /https?:\/\/[\w\-./?=&%]+/g;
  return Array.from(text.match(urlRegex) || []);
}

function isUploadedFilesSystemMessage(text: string) {
  return /^Applicant uploaded files:\s*\n?/i.test((text || "").trim());
}

function isSubmissionSystemMessage(text: string) {
  if (!text) return false;
  const t = text.trim();
  // Detect messages like: "Applicant submitted a SKEAP application." or similar
  return /^Applicant submitted\b/i.test(t) || /Applicant submitted a SKEAP application/i.test(t);
}

function isImageUrl(url: string) {
  return /(\.jpg|\.jpeg|\.jfif|\.png|\.gif|\.webp|\.avif|\.svg)(\?|$)/i.test(url);
}

function isPdfUrl(url: string) {
  return /\.pdfm?(\?|$)/i.test(url);
}

function getDocumentFormat(doc: DocumentItem) {
  const extensionSource = `${doc.previewUrl} ${doc.label}`;
  if (
    isPdfUrl(doc.previewUrl) ||
    /\.pdfm?(?:\?|$|\s)/i.test(extensionSource) ||
    doc.type.toLowerCase().includes("pdf") ||
    doc.type.toLowerCase().includes("application/pdf")
  ) {
    return "PDF";
  }
  if (doc.isImage || doc.type.toLowerCase().includes("image") || doc.type.toLowerCase().startsWith("image/")) {
    return "Image";
  }
  return doc.type || "Document";
}

function normalizeUrlForMatch(url: string): string {
  const candidate = String(url || "").trim();
  try {
    const parsed = new URL(candidate);
    parsed.hash = "";
    parsed.search = "";
    parsed.pathname = parsed.pathname.replace(/\/+$/, "");
    return parsed.toString().toLowerCase();
  } catch {
    return candidate.replace(/\/+$/, "").toLowerCase();
  }
}

function isPlaceholderUrl(url: string) {
  return /^(?:https?:\/\/)?(?:www\.)?example\.com(?:[\/\?#]|$)/i.test(String(url || "").trim());
}

function isValidPreviewUrl(url: string) {
  return typeof url === "string" && url.trim().length > 0 && !isPlaceholderUrl(url);
}

function extractFileNameFromUrl(url: string): string {
  try {
    const filename = url.split("/").pop() || "";
    const decoded = decodeURIComponent(filename);
    const cleaned = decoded.replace(/\+/g, " ").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
    return normalizeDocumentLabel(cleaned || "Document");
  } catch {
    return "Document";
  }
}

function normalizeDocumentLabel(raw: string): string {
  const label = (raw || "").trim();
  const keyword = label.toLowerCase();
  if (keyword.includes("barangay")) return "Barangay Clearance";
  if (keyword.includes("skeap") && keyword.includes("form")) return "SKEAP Form";
  if (keyword.includes("id") && keyword.includes("photo")) return "ID Photo";
  if (keyword.includes("passport")) return "Passport";
  if (keyword.includes("proof") && keyword.includes("address")) return "Proof of Address";
  if (keyword.includes("recommendation")) return "Recommendation Letter";
  const stripped = label.replace(/^[0-9]{8,}\s*[-_ ]?/, "").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  return stripped || "Document";
}

function areDocumentLabelsEquivalent(a: string, b: string) {
  const normalize = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const normalizedA = normalize(a);
  const normalizedB = normalize(b);
  if (normalizedA === normalizedB) return true;
  if (normalizedA.includes(normalizedB) || normalizedB.includes(normalizedA)) return true;
  if (/(barangay|residency|residence)/.test(normalizedA) && /(barangay|residency|residence)/.test(normalizedB)) return true;
  if (/(enrollment|certificate)/.test(normalizedA) && /(enrollment|certificate)/.test(normalizedB)) return true;
  if (/(grade|report|transcript)/.test(normalizedA) && /(grade|report|transcript)/.test(normalizedB)) return true;
  return false;
}

function findDocumentByReviewKey(application: ApplicationRecord, reviewKey: string): DocumentItem | undefined {
  if (reviewKey.startsWith("url-")) {
    const targetUrl = reviewKey.replace(/^url-/, "");
    const normalizedTargetUrl = normalizeUrlForMatch(targetUrl);
    const urlMatch = application.documents.find((doc) => normalizeUrlForMatch(doc.previewUrl) === normalizedTargetUrl);
    if (urlMatch) return urlMatch;

    const groupMatch = application.uploadGroups?.find((group) => normalizeUrlForMatch(group.url) === normalizedTargetUrl);
    if (groupMatch) {
      return {
        id: groupMatch.key,
        label: groupMatch.label,
        type: groupMatch.type,
        previewUrl: groupMatch.url,
        verified: groupMatch.verified ?? false,
        comment: "",
        isImage: groupMatch.isImage,
        ocrNameStatus: groupMatch.ocrNameStatus,
        ocrNameMessage: groupMatch.ocrNameMessage,
      };
    }

    return undefined;
  }

  const directMatch = application.documents.find((doc) => doc.id === reviewKey);
  if (directMatch) return directMatch;

  const group = application.uploadGroups?.find((upload) => upload.key === reviewKey);
  if (!group) return undefined;

  const normalizedGroupUrl = normalizeUrlForMatch(group.url);
  const urlMatch = application.documents.find((doc) => normalizeUrlForMatch(doc.previewUrl) === normalizedGroupUrl);
  if (urlMatch) return urlMatch;

  return {
    id: group.key,
    label: group.label,
    type: group.type,
    previewUrl: group.url,
    verified: group.verified ?? false,
    comment: "",
    isImage: group.isImage,
    ocrNameStatus: group.ocrNameStatus,
    ocrNameMessage: group.ocrNameMessage,
  };
}

function getReviewDocumentQueue(application: ApplicationRecord): DocumentItem[] {
  const queue: DocumentItem[] = (application.uploadGroups ?? []).map((group) => {
    const matchedDocument = findDocumentByReviewKey(application, group.key);
    return {
      id: group.key,
      label: group.label,
      type: group.type,
      previewUrl: group.url,
      verified: group.verified ?? matchedDocument?.verified ?? false,
      comment: group.adminRemark ?? matchedDocument?.comment ?? "",
      isImage: group.isImage,
      verificationStatus: group.verificationStatus,
      ocrNameStatus: group.ocrNameStatus,
      ocrNameMessage: group.ocrNameMessage,
    };
  });

  for (const document of application.documents) {
    const isAlreadyQueued = queue.some((queuedDocument) =>
      queuedDocument.id === document.id ||
      normalizeUrlForMatch(queuedDocument.previewUrl) === normalizeUrlForMatch(document.previewUrl)
    );
    if (!isAlreadyQueued) queue.push(document);
  }

  return queue;
}

function getDocumentInlineRemark(doc: DocumentItem, reviewThread: ApplicationMessage[]) {
  return (
    reviewThread
      .flatMap((message) => message.attachments ?? [])
      .filter((attachment) => attachment.fileId === doc.id)
      .map((attachment) => attachment.adminRemark)
      .filter(Boolean)
      .pop() ?? ""
  );
}

export default function SkeapApplicationsClient({
  applications: initialApplications,
  initialSelectedApplicationId,
  counts,
  initialCapacityFull,
  defaultPhysicalVerificationDays,
  hasNextPage: initialHasNextPage,
  initialCursor,
  initialAcademicYear,
}: {
  applications: ApplicationRecord[];
  initialSelectedApplicationId?: string;
  counts?: ApplicationCounts;
  initialCapacityFull: boolean;
  defaultPhysicalVerificationDays: number;
  hasNextPage: boolean;
  initialCursor: { id: string; createdAt: string } | null;
  initialAcademicYear: string;
}) {
  const router = useRouter();
  const initialFocusedApplication = initialApplications.find(
    (application) => application.id === initialSelectedApplicationId
  );
  const initialFilter =
    normalizeApplicationStatus(initialFocusedApplication?.status ?? "") === "Pre-qualified"
      ? "physical-ctc"
      : "pending";
  const [applications, setApplications] = useState<ApplicationRecord[]>(initialApplications);
  const [applicationCounts, setApplicationCounts] = useState<ApplicationCounts | undefined>(counts);
  const [isCapacityFull, setIsCapacityFull] = useState(initialCapacityFull);
  const [selectedAppId, setSelectedAppId] = useState<string>(
    initialSelectedApplicationId ?? initialApplications[0]?.id ?? "",
  );
  const [showMobileDetails, setShowMobileDetails] = useState(Boolean(initialSelectedApplicationId));
  const [viewFilter, setViewFilter] = useState<"pending" | "returned" | "physical-ctc" | "resubmitted" | "withdrawn">(initialFilter);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeSearchQuery, setActiveSearchQuery] = useState("");
  const [searchResultCount, setSearchResultCount] = useState<number | null>(null);
  const [searchApplications, setSearchApplications] = useState<ApplicationRecord[]>([]);
  const [searchCursor, setSearchCursor] = useState<{ id: string; createdAt: string } | null>(null);
  const [hasSearchNextPage, setHasSearchNextPage] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const selectedAcademicYear = initialAcademicYear;
  const itemsPerPage = 10;
  const [currentPage, setCurrentPage] = useState(1);
  const [activeTab, setActiveTab] = useState<"overview" | "documents" | "activity">("overview");
  const [cursor, setCursor] = useState(initialCursor);
  const [hasNextPage, setHasNextPage] = useState(initialHasNextPage);
  const [isFetchingNextPage, setIsFetchingNextPage] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPolling, setIsPolling] = useState(false);
  const isFetchingNextPageRef = useRef(false);
  const isRefreshingRef = useRef(false);
  const searchRequestRef = useRef<AbortController | null>(null);
  const [messageDraft, setMessageDraft] = useState("");
  const [attachedFileNotes, setAttachedFileNotes] = useState<AttachedFileNote[]>([]);
  const noteTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const activityMessagesContainerRef = useRef<HTMLDivElement | null>(null);
  const activityMessagesEndRef = useRef<HTMLDivElement | null>(null);
  const [isApproving, setIsApproving] = useState(false);
  const [isPrequalifying, setIsPrequalifying] = useState(false);
  const [showPrequalifyDeadlineModal, setShowPrequalifyDeadlineModal] = useState(false);
  const [prequalificationDeadline, setPrequalificationDeadline] = useState("");
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [physicalVerificationApplicationId, setPhysicalVerificationApplicationId] = useState<string | null>(null);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");
  const [isRejecting, setIsRejecting] = useState(false);
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnMessage, setReturnMessage] = useState("");
  const [isReturning, setIsReturning] = useState(false);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [activeReviewFile, setActiveReviewFile] = useState<string | null>(null);
  const [activeReviewDocuments, setActiveReviewDocuments] = useState<DocumentItem[]>([]);
  const [activeReviewIndex, setActiveReviewIndex] = useState(0);
  const [activeReviewApplicationId, setActiveReviewApplicationId] = useState<string | null>(null);
  const [reviewModalNote, setReviewModalNote] = useState("");
  const [reviewModalError, setReviewModalError] = useState<string | null>(null);
  const [isSavingReviewNote, setIsSavingReviewNote] = useState(false);
  const [isSavingDocumentVerification, setIsSavingDocumentVerification] = useState(false);
  const [reviewPreviewStatus, setReviewPreviewStatus] = useState<{
    applicationId: string;
    url: string;
    status: "ready" | "loaded" | "failed";
    previewUrl?: string;
  } | null>(null);
  const [optimisticVerification, setOptimisticVerification] = useState<{
    applicationId: string;
    reviewFile: string;
    verified: boolean;
  } | null>(null);

  const normalizedSearchQuery = searchQuery.trim().toLocaleLowerCase();
  const isRemoteSearch = normalizedSearchQuery.length >= 2;
  const displayedApplications = useMemo(() => {
    const sourceApplications = isRemoteSearch && searchResultCount !== null
      ? searchApplications
      : applications;
    return sourceApplications.filter((application) => {
      const matchesQuery = !normalizedSearchQuery ||
        application.applicantName.toLocaleLowerCase().includes(normalizedSearchQuery) ||
        application.applicantEmail.toLocaleLowerCase().includes(normalizedSearchQuery);
      return matchesQuery && (isRemoteSearch || matchesApplicationFilter(application, viewFilter));
    });
  }, [
    applications,
    isRemoteSearch,
    normalizedSearchQuery,
    searchApplications,
    searchResultCount,
    viewFilter,
  ]);

  const totalApplicantCount = isRemoteSearch
    ? searchResultCount ?? displayedApplications.length
    : normalizedSearchQuery
      ? displayedApplications.length
      : viewFilter === "pending"
      ? applicationCounts?.pending ?? displayedApplications.length
      : viewFilter === "physical-ctc"
        ? applicationCounts?.physicalCtc ?? displayedApplications.length
        : viewFilter === "returned"
          ? applicationCounts?.returned ?? displayedApplications.length
          : viewFilter === "resubmitted"
            ? applicationCounts?.resubmitted ?? displayedApplications.length
            : applicationCounts?.withdrawn ?? displayedApplications.length;
  const totalPages = Math.ceil(totalApplicantCount / itemsPerPage);
  const visiblePage = Math.min(currentPage, Math.max(totalPages, 1));
  const paginatedApplications = useMemo(
    () => displayedApplications.slice(
      (visiblePage - 1) * itemsPerPage,
      visiblePage * itemsPerPage
    ),
    [displayedApplications, visiblePage, itemsPerPage]
  );

  const selectedApplication =
    paginatedApplications.find((app) => app.id === selectedAppId) ?? paginatedApplications[0] ?? null;
  const effectiveSelectedAppId = selectedApplication?.id ?? "";

  const selectedStatus = normalizeApplicationStatus(selectedApplication?.status ?? "");
  const isApproved = selectedStatus === "Approved";
  const isWithdrawn = selectedStatus === "Withdrawn";
  const isWaitlisted = selectedStatus === "Waitlisted";
  const isPreQualified = selectedStatus === "Pre-qualified";
  const isPhysicalVerificationChecked =
    physicalVerificationApplicationId === selectedApplication?.id;
  const canPrequalify = selectedStatus === "Pending Review" || selectedStatus === "Resubmitted";
  const applicantStatusBadgeClass = isPreQualified
    ? "inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20"
    : `rounded-full border px-2.5 py-1 text-xs font-semibold ${
        isWithdrawn
          ? "border-slate-200 bg-slate-100 text-slate-600"
          : selectedStatus === "Returned"
          ? "border-amber-200 bg-amber-50 text-amber-700"
          : selectedStatus === "Resubmitted"
            ? "border-blue-200 bg-blue-50 text-blue-700"
            : selectedStatus === "Approved"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : selectedStatus === "Waitlisted"
                ? "border-amber-200 bg-amber-50 text-amber-700"
                : selectedStatus === "Rejected" || selectedStatus === "Ineligible"
                  ? "border-rose-200 bg-rose-50 text-rose-700"
                  : "border-slate-200 bg-slate-100 text-slate-700"
      }`;
  const applicantStatusLabel = isPreQualified
    ? "For Physical CTC"
    : isWithdrawn
      ? "Withdrawn"
    : selectedStatus === "Returned"
      ? "Correction Required"
      : selectedStatus;
  const isReviewFinalized =
    isApproved || isWaitlisted || isWithdrawn || selectedStatus === "Rejected" || selectedStatus === "Ineligible";
  const canReturnForEdits =
    !isReviewFinalized &&
    selectedStatus !== "Returned";

  const queueTitle = isRemoteSearch
    ? "Search Results"
    : viewFilter === "pending"
      ? "Digital Screening"
      : viewFilter === "returned"
        ? "Returned for Edits"
      : viewFilter === "physical-ctc"
        ? "Physical CTC Queue"
        : viewFilter === "resubmitted"
          ? "Resubmitted Review"
          : "Withdrawn";
  const isQueueLoading = isRefreshing || isFetchingNextPage;
  const isQueueEmpty =
    displayedApplications.length === 0 && totalApplicantCount === 0 && !isQueueLoading && !isSearching;

  function changeViewFilter(filter: typeof viewFilter) {
    setViewFilter(filter);
    setSearchQuery("");
    setActiveSearchQuery("");
    setSearchResultCount(null);
    setSearchApplications([]);
    setSearchCursor(null);
    setHasSearchNextPage(false);
    searchRequestRef.current?.abort();
    setIsSearching(false);
    setShowMobileDetails(false);
    setCurrentPage(1);
    setApplications([]);
    setSelectedAppId("");
    setCursor(null);
    setHasNextPage(false);
    void handleRefresh(selectedAcademicYear, {
      filter: filter === "returned" || filter === "withdrawn" ? filter : undefined,
    });
  }

  const stats = useMemo(() => {
    const derived = {
      pending: applications.filter((app) => {
        const status = normalizeApplicationStatus(app.status);
        return status === "Pending Review";
      }).length,
      returned: applications.filter((app) => normalizeApplicationStatus(app.status) === "Returned").length,
      physicalCtc: applications.filter((app) => normalizeApplicationStatus(app.status) === "Pre-qualified").length,
      resubmitted: applications.filter((app) => normalizeApplicationStatus(app.status) === "Resubmitted").length,
      withdrawn: applications.filter((app) => normalizeApplicationStatus(app.status) === "Withdrawn").length,
    };

    if (!applicationCounts) {
      return derived;
    }

    return {
      pending: applicationCounts.pending,
      returned: applicationCounts.returned,
      physicalCtc: applicationCounts.physicalCtc,
      resubmitted: applicationCounts.resubmitted ?? 0,
      withdrawn: applicationCounts.withdrawn,
    };
  }, [applicationCounts, applications]);

  const uploadGroups = useMemo(
    () => selectedApplication?.uploadGroups ?? [],
    [selectedApplication]
  );

  const applicationDetails = selectedApplication?.application;

  useEffect(() => {
    const applicationId = selectedApplication?.id;
    if (!applicationId) return;

    let isActive = true;
    const syncApplicantProfile = async () => {
      if (document.visibilityState !== "visible") return;

      try {
        const response = await fetch(
          `/api/admin/skeap-applications/${encodeURIComponent(applicationId)}`,
          { cache: "no-store" }
        );
        if (!response.ok) throw new Error("Failed to refresh applicant profile.");

        const result = await response.json() as {
          profile: Pick<ApplicationRecord, "applicantName" | "applicantEmail" | "applicantPhoneNumber" | "school" | "yearLevel" | "banWatchlistMatch">;
        };
        if (!isActive) return;

        setApplications((current) =>
          current.map((application) =>
            application.id === applicationId
              ? {
                  ...application,
                  ...result.profile,
                  application: application.application
                    ? {
                        ...application.application,
                        applicantName: result.profile.applicantName,
                        emailAddress: result.profile.applicantEmail,
                        contactNumber: result.profile.applicantPhoneNumber,
                      }
                    : application.application,
                }
              : application
          )
        );
      } catch (error) {
        console.error("Failed to sync current applicant profile:", error);
      }
    };

    const intervalId = window.setInterval(() => {
      void syncApplicantProfile();
    }, 30_000);
    window.addEventListener("focus", syncApplicantProfile);
    void syncApplicantProfile();

    return () => {
      isActive = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", syncApplicantProfile);
    };
  }, [selectedApplication?.id]);

  const documentMapByUrl = useMemo(
    () =>
      new Map<string, DocumentItem>(
        (selectedApplication?.documents ?? []).map((doc) => [normalizeUrlForMatch(doc.previewUrl), doc])
      ),
    [selectedApplication]
  );

  const [showApplicationForm, setShowApplicationForm] = useState(false);
  const [documentsModalApplication, setDocumentsModalApplication] =
    useState<AdminApplicationDocumentsRecord | null>(null);
  const { isDownloadingPdf, downloadError, setDownloadError, download } =
    useSkeapApplicationPdfDownload(
      selectedApplication
        ? `/api/applications/${encodeURIComponent(selectedApplication.id)}/download`
        : undefined
    );

  const verifyUploadGroups = useMemo(
    () => uploadGroups.filter((group) => group.key !== SKEAP_UPLOAD_KEY.PHOTO),
    [uploadGroups]
  );

  const visibleVerifyDocuments = useMemo<DocumentItem[]>(() => {
    if (verifyUploadGroups.length > 0) {
      const verificationKeys = [
        ...CORE_UPLOAD_KEYS,
        ...(verifyUploadGroups.some((group) => group.key === SKEAP_UPLOAD_KEY.VOTER_CERTIFICATE)
          ? [SKEAP_UPLOAD_KEY.VOTER_CERTIFICATE]
          : []),
      ];
      const updatedUploadKeys = selectedStatus === "Resubmitted"
        ? getLatestSkeapResubmissionUploadKeys(selectedApplication?.messages ?? [])
        : new Set<string>();
      return verificationKeys.map((key) => {
        const group = verifyUploadGroups.find((groupItem) => groupItem.key === key);
        const groupUrl = group?.url ?? "";
        const normalizedGroupUrl = normalizeUrlForMatch(groupUrl);
        const matchedDoc = selectedApplication?.documents.find((doc) => {
          const normalizedDocUrl = normalizeUrlForMatch(doc.previewUrl);
          return (
            normalizedDocUrl === normalizedGroupUrl ||
            doc.id === key ||
            areDocumentLabelsEquivalent(doc.label, SKEAP_UPLOAD_LABELS[key])
          );
        });

        return {
          id: key,
          label: SKEAP_UPLOAD_LABELS[key],
          type: group?.type ?? matchedDoc?.type ?? "Document",
          previewUrl: groupUrl || matchedDoc?.previewUrl || "",
          verified:
            group?.verified ??
            matchedDoc?.verified ??
            documentMapByUrl.get(normalizeUrlForMatch(groupUrl))?.verified ??
            false,
          comment:
            matchedDoc?.comment ?? documentMapByUrl.get(normalizeUrlForMatch(groupUrl))?.comment ?? "",
          isImage: group?.isImage ?? matchedDoc?.isImage ?? false,
          fileName: group?.name,
          updated: updatedUploadKeys.has(key),
          verificationStatus: group?.verificationStatus,
          ocrNameStatus: group?.ocrNameStatus,
          ocrNameMessage: group?.ocrNameMessage,
        };
      });
    }
    if (!selectedApplication) return [];
    return CORE_UPLOAD_KEYS.map((key) => {
      const doc = selectedApplication.documents.find((item) => item.id === key || areDocumentLabelsEquivalent(item.label, SKEAP_UPLOAD_LABELS[key]));
      return {
        id: key,
        label: SKEAP_UPLOAD_LABELS[key],
        type: doc?.type ?? "Document",
        previewUrl: doc?.previewUrl ?? "",
        verified: doc?.verified ?? false,
        comment: doc?.comment ?? "",
        isImage: doc?.isImage ?? false,
        verificationStatus: undefined,
        ocrNameStatus: undefined,
      };
    });
  }, [verifyUploadGroups, selectedApplication, documentMapByUrl, selectedStatus]);

  const screenableDocuments = useMemo(
    () => visibleVerifyDocuments.filter((document) => Boolean(document.previewUrl)),
    [visibleVerifyDocuments]
  );

  const screenedCount = screenableDocuments.filter((document) => document.verified).length;

  const verifiedCount = useMemo(
    () => CORE_UPLOAD_KEYS.filter((key) =>
      visibleVerifyDocuments.some((doc) => doc.id === key && doc.verified)
    ).length,
    [visibleVerifyDocuments]
  );

  const verifyDocumentCount = CORE_UPLOAD_KEYS.length;

  const isFullyVerified = useMemo(
    () => CORE_UPLOAD_KEYS.every((key) =>
      visibleVerifyDocuments.some((doc) => doc.id === key && doc.verified)
    ),
    [visibleVerifyDocuments]
  );

  const activeReviewDocument = useMemo(() => {
    if (!selectedApplication || !activeReviewFile) return undefined;
    return findDocumentByReviewKey(selectedApplication, activeReviewFile);
  }, [selectedApplication, activeReviewFile]);

  const activeReviewGroup = useMemo(
    () => selectedApplication?.uploadGroups?.find((group) => group.key === activeReviewFile || normalizeUrlForMatch(group.url) === normalizeUrlForMatch(activeReviewFile ?? "")),
    [selectedApplication, activeReviewFile]
  );

  const unresolvedPreviewUrl = activeReviewFile?.startsWith("url-") ? activeReviewFile.slice(4) : "";
  const activeReviewPreviewUrl = activeReviewDocument?.previewUrl || activeReviewGroup?.url || unresolvedPreviewUrl;
  const activeReviewLabel = activeReviewDocument?.label || activeReviewGroup?.label || (unresolvedPreviewUrl ? extractFileNameFromUrl(unresolvedPreviewUrl) : "Document preview");
  const activeReviewIsPdf =
    isPdfUrl(activeReviewPreviewUrl) ||
    activeReviewDocument?.type.toLowerCase().includes("pdf") === true ||
    activeReviewGroup?.type.toLowerCase().includes("pdf") === true;
  const activeReviewIsImage =
    activeReviewGroup?.isImage === true ||
    activeReviewDocument?.isImage === true ||
    isImageUrl(activeReviewPreviewUrl);
  const previewRequiresLoad = activeReviewIsPdf || activeReviewIsImage;
  const activeReviewPreviewSource = !previewRequiresLoad
    ? activeReviewPreviewUrl
    : reviewPreviewStatus?.applicationId === activeReviewApplicationId &&
      reviewPreviewStatus.url === activeReviewPreviewUrl
      ? reviewPreviewStatus.status === "ready" || reviewPreviewStatus.status === "loaded"
        ? reviewPreviewStatus.previewUrl ?? null
        : reviewPreviewStatus.status === "failed"
          ? activeReviewPreviewUrl
          : null
      : null;
  const isReviewPreviewLoading =
    Boolean(activeReviewFile && previewRequiresLoad && isValidPreviewUrl(activeReviewPreviewUrl)) &&
    (reviewPreviewStatus?.applicationId !== activeReviewApplicationId ||
      reviewPreviewStatus?.url !== activeReviewPreviewUrl);
  const hasValidPreview =
    isValidPreviewUrl(activeReviewPreviewUrl) &&
    (!previewRequiresLoad ||
      (reviewPreviewStatus?.applicationId === activeReviewApplicationId &&
        reviewPreviewStatus.url === activeReviewPreviewUrl &&
        reviewPreviewStatus.status === "loaded"));

  const persistedReviewVerified = activeReviewGroup?.verified ?? activeReviewDocument?.verified ?? false;
  const activeReviewVerified =
    optimisticVerification !== null &&
    optimisticVerification.applicationId === selectedApplication?.id &&
    optimisticVerification.reviewFile === activeReviewFile
      ? optimisticVerification.verified
      : persistedReviewVerified;
  const activeReviewVerificationStatus =
    activeReviewGroup?.verificationStatus ?? activeReviewDocument?.verificationStatus;
  const activeReviewOcrNameStatus = activeReviewGroup?.ocrNameStatus ?? activeReviewDocument?.ocrNameStatus;
  const activeReviewOcrNameMessage = activeReviewGroup?.ocrNameMessage ?? activeReviewDocument?.ocrNameMessage;
  const activeReviewNeedsManualReview = activeReviewGroup?.manualReview ?? false;

  useEffect(() => {
    if (
      !activeReviewFile ||
      !activeReviewApplicationId ||
      (!activeReviewIsPdf && !activeReviewIsImage) ||
      !isValidPreviewUrl(activeReviewPreviewUrl)
    ) {
      return;
    }

    const controller = new AbortController();
    let objectUrl: string | null = null;
    const requestContext = {
      applicationId: activeReviewApplicationId,
      url: activeReviewPreviewUrl,
    };

    void fetch(activeReviewPreviewUrl, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((response) => {
        if (!response.ok) throw new Error("Could not load this document preview.");
        return response.blob();
      })
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setReviewPreviewStatus({
          ...requestContext,
          status: "ready",
          previewUrl: objectUrl,
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Failed to load active SKEAP document preview:", error);
        setReviewPreviewStatus({ ...requestContext, status: "failed" });
      });

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [
    activeReviewApplicationId,
    activeReviewFile,
    activeReviewIsImage,
    activeReviewIsPdf,
    activeReviewPreviewUrl,
  ]);

  const activityMessages = useMemo(
    () => [...(selectedApplication?.messages ?? [])].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    ),
    [selectedApplication?.messages]
  );

  useEffect(() => {
    if (activeTab !== "activity") return;
    const container = activityMessagesContainerRef.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [activeTab, selectedApplication?.id, activityMessages.length]);

  const handleRefresh = useCallback(async (
    academicYear = selectedAcademicYear,
    {
      refreshServerData = true,
      silent = false,
      preserveApplication,
      filter,
    }: {
      refreshServerData?: boolean;
      silent?: boolean;
      preserveApplication?: ApplicationRecord;
      filter?: "returned" | "withdrawn";
    } = {}
  ) => {
    if (isRefreshingRef.current || isFetchingNextPageRef.current) return;

    isRefreshingRef.current = true;
    if (silent) {
      setIsPolling(true);
    } else {
      setIsRefreshing(true);
    }
    try {
      const params = new URLSearchParams({ academicYear });
      if (filter) params.set("filter", filter);
      const response = await fetch(`/api/admin/skeap-applications?${params}`, { cache: "no-store" });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const apiError = typeof payload === "object" && payload !== null && "error" in payload &&
          typeof payload.error === "string"
          ? payload.error
          : "Failed to refresh applications.";
        const detail = typeof payload === "object" && payload !== null && "detail" in payload &&
          typeof payload.detail === "string"
          ? ` ${payload.detail}`
          : "";
        throw new Error(`${apiError}${detail}`);
      }
      if (typeof payload !== "object" || payload === null || !("applications" in payload) ||
        !Array.isArray(payload.applications) || !("counts" in payload) ||
        typeof payload.counts !== "object" || payload.counts === null ||
        !("pending" in payload.counts) || typeof payload.counts.pending !== "number" ||
        !("physicalCtc" in payload.counts) || typeof payload.counts.physicalCtc !== "number" ||
          !("returned" in payload.counts) || typeof payload.counts.returned !== "number" ||
        !("withdrawn" in payload.counts) || typeof payload.counts.withdrawn !== "number" ||
        !("capacityFull" in payload) || typeof payload.capacityFull !== "boolean" ||
        !("hasNextPage" in payload) || typeof payload.hasNextPage !== "boolean" ||
        !("nextCursor" in payload)) {
        throw new Error("The application refresh response was incomplete or invalid.");
      }
      const page = payload as {
        applications: ApplicationRecord[];
        counts: ApplicationCounts;
        capacityFull: boolean;
        hasNextPage: boolean;
        nextCursor: { id: string; createdAt: string } | null;
        totalCount?: number | null;
      };

      setRefreshError(null);
      setApplicationCounts(page.counts);
      setIsCapacityFull(page.capacityFull);
      if (silent) {
        setApplications((current) => {
          const refreshedIds = new Set(page.applications.map((application) => application.id));
          return [
            ...page.applications,
            ...current.filter((application) => !refreshedIds.has(application.id)),
          ];
        });
      } else {
        const refreshedApplications = preserveApplication
          ? [
              preserveApplication,
              ...page.applications.filter((application) => application.id !== preserveApplication.id),
            ]
          : page.applications;
        setApplications(refreshedApplications);
        setCurrentPage(1);
        setSelectedAppId((currentId) =>
          refreshedApplications.some((application) => application.id === currentId)
            ? currentId
            : refreshedApplications[0]?.id ?? ""
        );
      }
      setCursor(page.nextCursor);
      setHasNextPage(page.hasNextPage);
      if (refreshServerData && academicYear === initialAcademicYear) router.refresh();
    } catch (error) {
      console.error(error);
      setRefreshError(error instanceof Error ? error.message : "Failed to refresh applications.");
    } finally {
      isRefreshingRef.current = false;
      if (silent) {
        setIsPolling(false);
      } else {
        setIsRefreshing(false);
      }
    }
  }, [initialAcademicYear, router, selectedAcademicYear]);

  const fetchSearchResults = useCallback(async (query: string, silent = false) => {
    searchRequestRef.current?.abort();
    const controller = new AbortController();
    searchRequestRef.current = controller;
    setIsSearching(true);
    try {
      const params = new URLSearchParams({
        academicYear: selectedAcademicYear,
        search: query,
      });
      const response = await fetch(`/api/admin/skeap-applications?${params}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const apiError = typeof payload === "object" && payload !== null && "error" in payload &&
          typeof payload.error === "string"
          ? payload.error
          : "Failed to search applications.";
        throw new Error(apiError);
      }
      if (typeof payload !== "object" || payload === null ||
        !("applications" in payload) || !Array.isArray(payload.applications) ||
        !("hasNextPage" in payload) || typeof payload.hasNextPage !== "boolean" ||
        !("nextCursor" in payload)) {
        throw new Error("The application search response was incomplete or invalid.");
      }
      if (controller.signal.aborted) return;

      const result = payload as {
        applications: ApplicationRecord[];
        counts?: ApplicationCounts;
        capacityFull?: boolean;
        totalCount?: number | null;
        hasNextPage: boolean;
        nextCursor: { id: string; createdAt: string } | null;
      };
      setRefreshError(null);
      if (result.counts) setApplicationCounts(result.counts);
      if (typeof result.capacityFull === "boolean") setIsCapacityFull(result.capacityFull);
      setSearchApplications((current) => silent
        ? [
            ...result.applications,
            ...current.filter((application) =>
              !result.applications.some((refreshed) => refreshed.id === application.id)
            ),
          ]
        : result.applications);
      setSearchResultCount(result.totalCount ?? result.applications.length);
      setSearchCursor(result.nextCursor);
      setHasSearchNextPage(result.hasNextPage);
      if (!silent) {
        setCurrentPage(1);
        setSelectedAppId((currentId) =>
          result.applications.some((application) => application.id === currentId)
            ? currentId
            : result.applications[0]?.id ?? ""
        );
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error("Failed to search SKEAP applications:", error);
      setRefreshError(error instanceof Error ? error.message : "Failed to search applications.");
    } finally {
      if (searchRequestRef.current === controller) {
        searchRequestRef.current = null;
        setIsSearching(false);
      }
    }
  }, [selectedAcademicYear]);

  const refreshCurrentSearchOrQueue = useCallback(async (
    options: { preserveApplication?: ApplicationRecord } = {},
  ) => {
    if (isRemoteSearch && activeSearchQuery) {
      await fetchSearchResults(activeSearchQuery);
    } else {
      await handleRefresh(selectedAcademicYear, {
        refreshServerData: false,
        ...options,
        ...(viewFilter === "withdrawn" || viewFilter === "returned" ? { filter: viewFilter } : {}),
      });
    }
  }, [
    activeSearchQuery,
    fetchSearchResults,
    handleRefresh,
    isRemoteSearch,
    selectedAcademicYear,
    viewFilter,
  ]);

  function handleQueueSearchChange(value: string) {
    const query = value.trim();
    searchRequestRef.current?.abort();
    searchRequestRef.current = null;
    setIsSearching(false);
    setSearchQuery(value);
    setActiveSearchQuery(query.length >= 2 ? query : "");
    setSearchApplications([]);
    setSearchResultCount(null);
    setSearchCursor(null);
    setHasSearchNextPage(false);
    setCurrentPage(1);
    setSelectedAppId("");
    setRefreshError(null);
  }

  useEffect(() => {
    if (!isRemoteSearch || !activeSearchQuery) return;

    const timeoutId = window.setTimeout(() => {
      void fetchSearchResults(activeSearchQuery);
    }, 250);
    return () => {
      window.clearTimeout(timeoutId);
      searchRequestRef.current?.abort();
    };
  }, [activeSearchQuery, fetchSearchResults, isRemoteSearch]);

  useEffect(() => {
    const refreshSilently = () => {
      if (document.visibilityState === "visible") {
        if (isRemoteSearch && activeSearchQuery) {
          void fetchSearchResults(activeSearchQuery, true);
        } else {
          void handleRefresh(selectedAcademicYear, {
            refreshServerData: false,
            silent: true,
            ...(viewFilter === "withdrawn" || viewFilter === "returned" ? { filter: viewFilter } : {}),
          });
        }
      }
    };
    const intervalId = window.setInterval(refreshSilently, 15_000);
    document.addEventListener("visibilitychange", refreshSilently);
    window.addEventListener("focus", refreshSilently);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", refreshSilently);
      window.removeEventListener("focus", refreshSilently);
    };
  }, [activeSearchQuery, fetchSearchResults, handleRefresh, isRemoteSearch, selectedAcademicYear, viewFilter]);

  const fetchNextPage = useCallback(async (minimumVisibleCount: number) => {
    const activeHasNextPage = isRemoteSearch ? hasSearchNextPage : hasNextPage;
    const activeCursor = isRemoteSearch ? searchCursor : cursor;
    if (!activeHasNextPage || isFetchingNextPageRef.current || isRefreshingRef.current ||
      isSearching || !activeCursor) return false;

    isFetchingNextPageRef.current = true;
    setIsFetchingNextPage(true);
    try {
      let nextCursor: { id: string; createdAt: string } | null = activeCursor;
      let morePages: boolean = activeHasNextPage;
      let visibleCount = displayedApplications.length;
      const currentApplications = isRemoteSearch && searchResultCount !== null
        ? searchApplications
        : applications;
      const loadedIds = new Set(currentApplications.map((application) => application.id));
      const newApplications: ApplicationRecord[] = [];

      while (morePages && nextCursor && visibleCount < minimumVisibleCount) {
        const params = new URLSearchParams({
          academicYear: selectedAcademicYear,
          cursorId: nextCursor.id,
          cursorDate: nextCursor.createdAt,
        });
        if (isRemoteSearch && activeSearchQuery) {
          params.set("search", activeSearchQuery);
        } else if (!isRemoteSearch && (viewFilter === "withdrawn" || viewFilter === "returned")) {
          params.set("filter", viewFilter);
        }
        const response = await fetch(`/api/admin/skeap-applications?${params}`, { cache: "no-store" });
        if (!response.ok) throw new Error("Failed to load more applications.");

        const page = await response.json() as {
          applications: ApplicationRecord[];
          hasNextPage: boolean;
          nextCursor: { id: string; createdAt: string } | null;
        };
        const uniqueApplications = page.applications.filter((application) => {
          if (loadedIds.has(application.id)) return false;
          loadedIds.add(application.id);
          return true;
        });

        newApplications.push(...uniqueApplications);
        visibleCount += uniqueApplications.filter((application) =>
          isRemoteSearch || matchesApplicationFilter(application, viewFilter)
        ).length;
        nextCursor = page.nextCursor;
        morePages = page.hasNextPage;
      }

      if (newApplications.length > 0) {
        if (isRemoteSearch) {
          setSearchApplications((current) => [...current, ...newApplications]);
        } else {
          setApplications((current) => [...current, ...newApplications]);
        }
      }
      if (isRemoteSearch) {
        setSearchCursor(nextCursor);
        setHasSearchNextPage(morePages);
      } else {
        setCursor(nextCursor);
        setHasNextPage(morePages);
      }
      return true;
    } catch (error) {
      console.error(error);
      return false;
    } finally {
      isFetchingNextPageRef.current = false;
      setIsFetchingNextPage(false);
    }
  }, [
    activeSearchQuery,
    applications,
    cursor,
    displayedApplications.length,
    hasNextPage,
    hasSearchNextPage,
    isRemoteSearch,
    isSearching,
    searchApplications,
    searchCursor,
    searchResultCount,
    selectedAcademicYear,
    viewFilter,
  ]);

  const autoFetchKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const activeHasNextPage = isRemoteSearch ? hasSearchNextPage : hasNextPage;
    const activeCursor = isRemoteSearch ? searchCursor : cursor;
    const minimumVisibleCount = Math.min(visiblePage * itemsPerPage, totalApplicantCount);
    if (
      !activeHasNextPage ||
      isQueueLoading ||
      isSearching ||
      totalApplicantCount === 0 ||
      displayedApplications.length >= minimumVisibleCount ||
      !activeCursor
    ) {
      return;
    }

    const cursorKey = `${viewFilter}:${activeSearchQuery}:${activeCursor.id}:${activeCursor.createdAt}`;
    if (autoFetchKeyRef.current === cursorKey) return;
    autoFetchKeyRef.current = cursorKey;
    void fetchNextPage(minimumVisibleCount);
  }, [
    activeSearchQuery,
    cursor,
    displayedApplications.length,
    fetchNextPage,
    hasNextPage,
    hasSearchNextPage,
    isRemoteSearch,
    isSearching,
    isQueueLoading,
    itemsPerPage,
    searchCursor,
    totalApplicantCount,
    viewFilter,
    visiblePage,
  ]);

  async function handleQueuePageChange(targetPage: number) {
    const nextPage = Math.min(totalPages, Math.max(1, targetPage));
    if (nextPage <= visiblePage) {
      setCurrentPage(nextPage);
      return;
    }

    const minimumVisibleCount = Math.min(nextPage * itemsPerPage, totalApplicantCount);
    if (
      displayedApplications.length < minimumVisibleCount &&
      (isRemoteSearch ? hasSearchNextPage : hasNextPage) &&
      !(await fetchNextPage(minimumVisibleCount))
    ) {
      return;
    }

    setCurrentPage(nextPage);
  }

  const updateSelectedApplication = useCallback(
    (updater: (application: ApplicationRecord) => ApplicationRecord) => {
      setApplications((current) =>
        current.map((application) =>
          application.id === selectedApplication?.id ? updater(application) : application
        )
      );
      setSearchApplications((current) =>
        current.map((application) =>
          application.id === selectedApplication?.id ? updater(application) : application
        )
      );
    },
    [selectedApplication?.id]
  );

  async function toggleDocumentVerified(documentId: string) {
    if (!selectedApplication || isReviewFinalized) return;
    const matchedDocument = findDocumentByReviewKey(selectedApplication, documentId);
    if (!matchedDocument) return;

    const uploadGroup = selectedApplication.uploadGroups?.find(
      (group) => group.key === documentId || normalizeUrlForMatch(group.url) === normalizeUrlForMatch(matchedDocument.previewUrl)
    );
    const documentKey = uploadGroup?.key ?? documentId;
    if (!SKEAP_UPLOAD_ORDER.includes(documentKey as (typeof SKEAP_UPLOAD_ORDER)[number])) return;

    const verified = !activeReviewVerified;
    const fileUrl = uploadGroup?.url ?? matchedDocument.previewUrl;
    const optimisticState = {
      applicationId: selectedApplication.id,
      reviewFile: documentId,
      verified,
    };
    setOptimisticVerification(optimisticState);
    setIsSavingDocumentVerification(true);
    setReviewModalError(null);
    try {
      const response = await fetch(`/api/admin/skeap-applications/${encodeURIComponent(selectedApplication.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentKey,
          fileUrl,
          verified,
        }),
      });
      const result = await response.json() as { verified?: unknown; error?: unknown };
      if (!response.ok || result.verified !== verified) {
        throw new Error(typeof result.error === "string" ? result.error : "Failed to update document verification.");
      }

      const normalizedUrl = normalizeUrlForMatch(fileUrl);
      updateSelectedApplication((application) => ({
        ...application,
        documents: application.documents.map((document) =>
          normalizeUrlForMatch(document.previewUrl) === normalizedUrl
            ? { ...document, verified }
            : document
        ),
        uploadGroups: application.uploadGroups?.map((group) =>
          group.key === documentKey
            ? { ...group, verified }
            : group
        ),
      }));
      setOptimisticVerification(null);
    } catch (error) {
      console.error("Failed to update document verification:", error);
      setOptimisticVerification(null);
      setReviewModalError(error instanceof Error ? error.message : "Failed to update document verification.");
    } finally {
      setIsSavingDocumentVerification(false);
    }
  }

  const saveActiveReviewRemark = useCallback(async () => {
    const note = reviewModalNote.trim();
    if (!selectedApplication || !activeReviewFile || isSavingReviewNote) return false;

    const matchedDocument = findDocumentByReviewKey(selectedApplication, activeReviewFile);
    const uploadGroup = selectedApplication.uploadGroups?.find(
      (group) =>
        group.key === activeReviewFile ||
        normalizeUrlForMatch(group.url) === normalizeUrlForMatch(matchedDocument?.previewUrl ?? "")
    );
    const savedRemark = uploadGroup?.adminRemark ?? matchedDocument?.comment ?? "";
    if (note === savedRemark.trim()) return true;

    if (!uploadGroup) {
      setReviewModalError("This document could not be matched to the application. Keep the note open and try again.");
      return false;
    }

    setIsSavingReviewNote(true);
    setReviewModalError(null);
    try {
      const response = await fetch(`/api/admin/skeap-applications/${encodeURIComponent(selectedApplication.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentKey: uploadGroup.key,
          fileUrl: uploadGroup.url,
          adminRemark: note,
        }),
      });
      const result = await response.json() as { adminRemark?: unknown; error?: unknown };
      if (!response.ok || result.adminRemark !== note) {
        throw new Error(typeof result.error === "string" ? result.error : "Failed to save the private document remark.");
      }

      updateSelectedApplication((application) => ({
        ...application,
        documents: application.documents.map((document) =>
          normalizeUrlForMatch(document.previewUrl) === normalizeUrlForMatch(uploadGroup.url)
            ? { ...document, comment: note }
            : document
        ),
        uploadGroups: application.uploadGroups?.map((group) =>
          group.key === uploadGroup.key ? { ...group, adminRemark: note } : group
        ),
      }));
      setReviewModalNote(note);
      return true;
    } catch (error) {
      console.error(error);
      setReviewModalError(error instanceof Error ? error.message : "Failed to save the private document remark.");
      return false;
    } finally {
      setIsSavingReviewNote(false);
    }
  }, [
    activeReviewFile,
    isSavingReviewNote,
    reviewModalNote,
    selectedApplication,
    updateSelectedApplication,
  ]);

  const navigateToReviewIndex = useCallback(async (nextIndex: number) => {
    if (
      nextIndex < 0 ||
      nextIndex >= activeReviewDocuments.length ||
      isSavingReviewNote ||
      isSavingDocumentVerification
    ) {
      return;
    }

    if (!(await saveActiveReviewRemark())) return;

    const nextDocument = activeReviewDocuments[nextIndex];
    if (!nextDocument) return;
    const nextGroup = selectedApplication?.uploadGroups?.find(
      (group) =>
        group.key === nextDocument.id ||
        normalizeUrlForMatch(group.url) === normalizeUrlForMatch(nextDocument.previewUrl)
    );
    setReviewPreviewStatus(null);
    setActiveReviewIndex(nextIndex);
    setActiveReviewFile(nextDocument.id);
    setReviewModalNote(nextGroup?.adminRemark ?? nextDocument.comment ?? "");
    setReviewModalError(null);
  }, [
    activeReviewDocuments,
    isSavingDocumentVerification,
    isSavingReviewNote,
    saveActiveReviewRemark,
    selectedApplication,
  ]);

  async function handleSaveAndCloseReviewNote() {
    if (!(await saveActiveReviewRemark())) return;
    setActiveReviewFile(null);
    setActiveReviewDocuments([]);
    setActiveReviewIndex(0);
    setActiveReviewApplicationId(null);
    setReviewModalNote("");
    setReviewModalError(null);
  }

  async function handleSaveAndNextReviewNote() {
    if (activeReviewIndex < activeReviewDocuments.length - 1) {
      await navigateToReviewIndex(activeReviewIndex + 1);
      return;
    }
    await handleSaveAndCloseReviewNote();
  }

  useEffect(() => {
    if (!activeReviewFile) return;

    function handleReviewNavigationKeyDown(event: KeyboardEvent) {
      const activeElement = document.activeElement;
      if (activeElement instanceof HTMLTextAreaElement || activeElement instanceof HTMLInputElement) return;
      if (isSavingReviewNote || isSavingDocumentVerification) return;

      if (event.key === "ArrowLeft" && activeReviewIndex > 0) {
        event.preventDefault();
        void navigateToReviewIndex(activeReviewIndex - 1);
      } else if (
        event.key === "ArrowRight" &&
        activeReviewIndex < activeReviewDocuments.length - 1
      ) {
        event.preventDefault();
        void navigateToReviewIndex(activeReviewIndex + 1);
      }
    }

    window.addEventListener("keydown", handleReviewNavigationKeyDown);
    return () => window.removeEventListener("keydown", handleReviewNavigationKeyDown);
  }, [
    activeReviewDocuments.length,
    activeReviewFile,
    activeReviewIndex,
    isSavingDocumentVerification,
    isSavingReviewNote,
    navigateToReviewIndex,
  ]);

  function openReturnModal() {
    const documentRemarks = (selectedApplication?.uploadGroups ?? [])
      .filter((group) => group.adminRemark?.trim())
      .map((group) => `- ${group.label}: ${group.adminRemark!.trim()}`);
    const compiledMessage = documentRemarks.length > 0
      ? `Please review and correct the following documents:\n\n${documentRemarks.join("\n")}`
      : "";

    setReturnError(null);
    setReturnMessage(compiledMessage);
    setShowReturnModal(true);
  }

  function openDocumentReview(reviewKey: string, scopedQueue?: DocumentItem[]) {
    if (!selectedApplication) return;

    const document = findDocumentByReviewKey(selectedApplication, reviewKey);
    const targetUrl = reviewKey.startsWith("url-") ? reviewKey.slice(4) : document?.previewUrl ?? "";
    const documents = scopedQueue ?? getReviewDocumentQueue(selectedApplication);
    let activeIndex = documents.findIndex(
      (candidate) =>
        candidate.id === reviewKey ||
        (targetUrl && normalizeUrlForMatch(candidate.previewUrl) === normalizeUrlForMatch(targetUrl))
    );

    if (activeIndex < 0) {
      if (scopedQueue) return;
      const fallbackDocument = document ?? (targetUrl
        ? {
            id: reviewKey,
            label: extractFileNameFromUrl(targetUrl),
            type: isPdfUrl(targetUrl) ? "PDF" : "Document",
            previewUrl: targetUrl,
            verified: false,
            comment: "",
            isImage: isImageUrl(targetUrl),
          }
        : undefined);
      if (!fallbackDocument) return;
      documents.push(fallbackDocument);
      activeIndex = documents.length - 1;
    }

    const activeDocument = documents[activeIndex];
    if (!activeDocument) return;
    const uploadGroup = selectedApplication.uploadGroups?.find(
      (group) =>
        group.key === activeDocument.id ||
        normalizeUrlForMatch(group.url) === normalizeUrlForMatch(activeDocument.previewUrl)
    );

    setActiveReviewDocuments(documents);
    setActiveReviewIndex(activeIndex);
    setActiveReviewApplicationId(selectedApplication.id);
    setReviewPreviewStatus(null);
    setReviewModalNote(uploadGroup?.adminRemark ?? activeDocument.comment ?? "");
    setReviewModalError(null);
    setActiveReviewFile(activeDocument.id);
  }

  async function saveReviewUpdate(
    action: "message" | "approve" | "prequalify" | "return",
    text: string,
    attachments: AttachedFileNote[],
    physicalDocumentsConfirmed = false,
    physicalVerificationDeadline?: string,
  ) {
    if (!selectedApplication) return;

    const payload = {
      action,
      text,
      attachments: attachments.length > 0 ? attachments : undefined,
      ...(physicalDocumentsConfirmed ? { physicalDocumentsConfirmed: true } : {}),
      ...(physicalVerificationDeadline ? { physicalVerificationDeadline } : {}),
    } as const;

    const response = await fetch(`/api/inquiries/${selectedApplication.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error || "Failed to send review update");
    }

    const body = await response.json();
    return {
      reviewThread: body.reviewThread as ApplicationMessage[] | undefined,
      reviewStatus: typeof body.reviewStatus === "string" ? body.reviewStatus : undefined,
      response: typeof body.response === "string" ? body.response : undefined,
    };
  }

  async function handleSendMessage() {
    if (isReviewFinalized) return;
    if (!messageDraft.trim() && attachedFileNotes.length === 0) return;
    if (!selectedApplication) return;

    try {
        const result = await saveReviewUpdate("message", messageDraft.trim(), attachedFileNotes);
      if (result?.reviewThread) {
        const reviewThread = result.reviewThread;
        const nextStatus = result.reviewStatus || selectedApplication.status;
        const flaggedFileIds = attachedFileNotes.map((attachment) => attachment.fileId);

        updateSelectedApplication((application) => {
          const applicantMessage =
            application.messages.find((message) => message.role === "applicant") ?? application.messages[0];
          return {
            ...application,
            status: nextStatus,
            documents: application.documents.map((doc) =>
              flaggedFileIds.includes(doc.id)
                ? { ...doc, status: "Returned" }
                : doc
            ),
            messages: applicantMessage ? [applicantMessage, ...reviewThread] : [...reviewThread],
          };
        });
      }
      setMessageDraft("");
      setAttachedFileNotes([]);
    } catch (error) {
      console.error(error);
    }
  }

  async function rejectApplication(reason: string) {
    if (!selectedApplication) throw new Error("No application selected");

    const response = await fetch(`/api/inquiries/${selectedApplication.id}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error || "Failed to reject application");
    }

    return response.json();
  }

  async function handleConfirmReject() {
    if (!selectedApplication || isReviewFinalized || !rejectionReason.trim()) return;

    setIsRejecting(true);
    setRejectError(null);

    try {
      await rejectApplication(rejectionReason.trim());
      router.refresh();
      updateSelectedApplication((application) => ({
        ...application,
        status: "REJECTED",
        messages: [
          {
            id: `admin-reject-${Date.now()}`,
            role: "admin",
            createdAt: new Date().toISOString(),
            text: `Reason for rejection: ${rejectionReason.trim()}`,
          },
          ...application.messages,
        ],
      }));
      setSelectedAppId((currentSelectedId) => {
        const nextOpenApplication = displayedApplications.find((app) => app.id !== currentSelectedId);
        return nextOpenApplication?.id ?? currentSelectedId;
      });
      await refreshCurrentSearchOrQueue();
      setShowRejectModal(false);
      setRejectionReason("");
    } catch (error) {
      setRejectError(error instanceof Error ? error.message : "Unable to reject application.");
      console.error(error);
    } finally {
      setIsRejecting(false);
    }
  }

  function openPrequalifyDeadlineModal() {
    const manilaDate = new Date(Date.now() + 8 * 60 * 60 * 1000);
    manilaDate.setUTCDate(manilaDate.getUTCDate() + defaultPhysicalVerificationDays);
    manilaDate.setUTCHours(17, 0, 0, 0);
    setPrequalificationDeadline(manilaDate.toISOString().slice(0, 16));
    setApprovalError(null);
    setShowPrequalifyDeadlineModal(true);
  }

  async function handlePrequalify() {
    if (!selectedApplication || isReviewFinalized || isPrequalifying || isPreQualified || !prequalificationDeadline) return;
    if (!isFullyVerified) return;

    setApprovalError(null);
    setIsPrequalifying(true);
    try {
      const deadlineIso = new Date(`${prequalificationDeadline}:00+08:00`).toISOString();
      const prequalificationText = buildPhysicalVerificationNoticeBody(deadlineIso);
      const result = await saveReviewUpdate(
        "prequalify",
        prequalificationText,
        [],
        false,
        deadlineIso,
      );
      const updatedApplication: ApplicationRecord = {
        ...selectedApplication,
        status: result?.reviewStatus ?? "Pre-qualified",
        application: {
          ...selectedApplication.application,
          physicalVerificationDeadline: deadlineIso,
        },
        messages: result?.reviewThread ?? selectedApplication.messages,
      };
      setShowPrequalifyDeadlineModal(false);
      setPhysicalVerificationApplicationId(null);
      setApplicationCounts((current) =>
        current
          ? {
              ...current,
              pending: Math.max(0, current.pending - (selectedStatus === "Pending Review" ? 1 : 0)),
              physicalCtc: current.physicalCtc + 1,
              resubmitted: Math.max(
                0,
                (current.resubmitted ?? 0) - (selectedStatus === "Resubmitted" ? 1 : 0)
              ),
            }
          : current
      );
      setViewFilter("physical-ctc");
      updateSelectedApplication(() => updatedApplication);
      router.refresh();
      await refreshCurrentSearchOrQueue({ preserveApplication: updatedApplication });
    } catch (error) {
      setApprovalError(error instanceof Error ? error.message : "Unable to pre-qualify application.");
      console.error(error);
    } finally {
      setIsPrequalifying(false);
    }
  }

  async function handleApprove() {
    if (
      !selectedApplication ||
      !isPreQualified ||
      isReviewFinalized ||
      isApproving ||
      physicalVerificationApplicationId !== selectedApplication.id
    ) return;

    setIsApproving(true);
    setApprovalError(null);
    try {
      const approvalText = "The applicant's physical Certified True Copies were verified at Barangay Hall.";
      const result = await saveReviewUpdate("approve", approvalText, [], true);
      window.dispatchEvent(new Event("admin-waitlist-updated"));
      router.refresh();
      const reviewThread = result?.reviewThread;
      const resultingStatus = result?.reviewStatus ?? "Approved";
      const updatedApplication: ApplicationRecord = {
        ...selectedApplication,
        status: resultingStatus,
        application: {
          ...selectedApplication.application,
          physicalDocumentsConfirmed: true,
        },
        messages: reviewThread ?? [
          {
            id: `msg-${Date.now()}`,
            role: "admin",
            createdAt: new Date().toISOString(),
            text: result?.response ?? approvalText,
          },
          ...selectedApplication.messages,
        ],
      };
      setPhysicalVerificationApplicationId(null);
      setApplicationCounts((current) =>
        current
          ? {
              ...current,
              physicalCtc: Math.max(0, current.physicalCtc - 1),
            }
          : current
      );
      updateSelectedApplication(() => updatedApplication);

      if (normalizeApplicationStatus(resultingStatus) === "Approved") {
        setViewFilter("pending");
        setCurrentPage(1);
        setSelectedAppId("");
        await refreshCurrentSearchOrQueue();
      } else {
        await refreshCurrentSearchOrQueue();
      }
    } catch (error) {
      setApprovalError(error instanceof Error ? error.message : "Unable to approve application.");
      console.error(error);
    } finally {
      setIsApproving(false);
    }
  }

  async function handleConfirmReturn() {
    const corrections = returnMessage.trim();
    if (!selectedApplication || !corrections || isReturning) return;

    setIsReturning(true);
    setReturnError(null);
    try {
      const draftAttachments = (selectedApplication.uploadGroups ?? [])
        .filter((group) => group.adminRemark?.trim())
        .map((group): AttachedFileNote => ({
          fileId: group.key,
          fileName: group.label,
          fileUrl: group.url,
          fileType: group.type,
          adminRemark: group.adminRemark!.trim(),
        }));
      const result = await saveReviewUpdate("return", corrections, draftAttachments);
      if (result?.reviewThread) {
        setPhysicalVerificationApplicationId(null);
        updateSelectedApplication((application) => ({
          ...application,
          status: result.reviewStatus || "Returned",
          messages: result.reviewThread || application.messages,
        }));
      }
      setShowReturnModal(false);
      setReturnMessage("");
      router.refresh();
      await refreshCurrentSearchOrQueue();
    } catch (error) {
      setReturnError(error instanceof Error ? error.message : "Unable to return application for edits.");
      console.error(error);
    } finally {
      setIsReturning(false);
    }
  }

  // Always render the workspace shell; returned applications re-enter the queue after resubmission.

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto flex min-h-screen max-w-[1480px] gap-6 px-6">
        <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 pb-20">
          <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <span className="text-[10px] font-bold tracking-widest text-slate-400 uppercase">SKEAP Applications</span>
              <h1 className="mt-0.5 mb-1.5 text-2xl font-bold tracking-tight text-slate-900">Application review workspace</h1>
              <p className="max-w-2xl text-sm leading-relaxed text-slate-500">
                Select an application to inspect uploaded files, leave reviewer notes, and approve or return applicants.
              </p>
            </div>
          </header>

          <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <ApplicationMetricCard
              label="Pending Review"
              value={stats.pending}
              subtitle="in queue"
              icon={Clock}
              active={viewFilter === "pending"}
              onClick={() => changeViewFilter("pending")}
            />
            <ApplicationMetricCard
              label="Returned for Edits"
              value={stats.returned}
              subtitle="awaiting applicant re-upload"
              icon={CornerUpLeft}
              active={viewFilter === "returned"}
              onClick={() => changeViewFilter("returned")}
            />
            <ApplicationMetricCard
              label="Resubmitted"
              value={stats.resubmitted}
              subtitle="updated digital files"
              icon={RefreshCcw}
              active={viewFilter === "resubmitted"}
              onClick={() => changeViewFilter("resubmitted")}
            />
            <ApplicationMetricCard
              label="For Physical CTC"
              value={stats.physicalCtc}
              subtitle="awaiting in-person verification"
              icon={CheckCircle2}
              active={viewFilter === "physical-ctc"}
              onClick={() => changeViewFilter("physical-ctc")}
            />
            <ApplicationMetricCard
              label="Withdrawn"
              value={stats.withdrawn}
              subtitle="cancelled by applicant"
              icon={X}
              active={viewFilter === "withdrawn"}
              onClick={() => changeViewFilter("withdrawn")}
            />
          </div>

          <section className="flex w-full flex-col items-stretch overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-sm lg:h-[calc(100vh-200px)] lg:flex-row">
            <aside className={`${showMobileDetails ? "hidden lg:flex" : "flex"} h-full max-h-[calc(100vh-200px)] min-h-[500px] w-full shrink-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 lg:min-h-0 lg:w-96 lg:rounded-r-none lg:border-b-0 lg:border-r`}>
              <div className="z-10 flex shrink-0 flex-col gap-3 border-b border-slate-200 bg-slate-50/90 p-5 backdrop-blur-sm">
                <div className="flex items-start justify-between">
                  <div className="min-w-0">
                    <p className="text-xs uppercase tracking-[0.35em] text-slate-500">Applicant queue</p>
                    <h2 className="mt-3 text-lg font-bold tracking-tight text-slate-900 truncate">{queueTitle}</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => isRemoteSearch && activeSearchQuery
                      ? void fetchSearchResults(activeSearchQuery)
                      : void handleRefresh(selectedAcademicYear, {
                          ...(viewFilter === "withdrawn" || viewFilter === "returned"
                            ? { filter: viewFilter }
                            : {}),
                        })}
                    disabled={isRefreshing || isPolling || isFetchingNextPage || isSearching}
                    title="Refresh queue"
                    aria-label={isPolling ? "Checking for queue updates" : "Refresh queue"}
                    className="group shrink-0 rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:cursor-wait disabled:opacity-60"
                  >
                    <RefreshCw className={`h-4 w-4 transition-transform duration-500 group-hover:rotate-180 ${isRefreshing || isPolling || isSearching ? "animate-spin" : ""}`} />
                  </button>
                </div>
                <div className="relative">
                  <label htmlFor="skeap-queue-search" className="sr-only">
                    Filter queue or search all application records
                  </label>
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    id="skeap-queue-search"
                    type="text"
                    inputMode="search"
                    value={searchQuery}
                    onChange={(event) => handleQueueSearchChange(event.target.value)}
                    placeholder="Filter queue or search all records..."
                    className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:bg-white focus:outline-none"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => handleQueueSearchChange("")}
                      aria-label="Clear queue search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                {refreshError ? (
                  <p role="alert" className="text-xs leading-5 text-rose-700">{refreshError}</p>
                ) : null}
                {isSearching ? (
                  <p role="status" className="text-xs text-slate-500">Searching all application records…</p>
                ) : null}
                {activeSearchQuery ? (
                  <p className="truncate text-xs text-slate-500">
                    Matching &ldquo;{activeSearchQuery}&rdquo; across all application statuses
                  </p>
                ) : null}
              </div>

              <div
                className="custom-scroll custom-scroll-visible flex min-h-0 flex-1 flex-col space-y-3 overflow-y-auto bg-white p-4"
                aria-busy={isQueueLoading || isSearching}
              >
                {isQueueLoading ? (
                    Array.from({ length: 6 }, (_, index) => (
                      <QueueItemSkeleton key={`queue-skeleton-${index}`} />
                    ))
                ) : paginatedApplications.map((application) => {
                    const normalizedStatus = normalizeApplicationStatus(application.status);
                    const isCrossStatusSearchMatch =
                      isRemoteSearch && !matchesApplicationFilter(application, viewFilter);
                    return (
                    <button
                      key={application.id}
                      type="button"
                      onClick={() => {
                        setSelectedAppId(application.id);
                        setShowMobileDetails(true);
                      }}
                      aria-pressed={application.id === effectiveSelectedAppId}
                      className={`flex w-full cursor-pointer items-start gap-3 rounded-lg px-3 py-3 text-left transition-colors ${
                        application.id === effectiveSelectedAppId
                          ? "bg-slate-100 text-slate-900 shadow-none ring-1 ring-slate-200"
                          : "text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-xs font-semibold text-slate-600">
                        {getApplicantInitials(application.applicantName)}
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex min-w-0 items-center gap-2">
                          <p className="truncate text-xs font-semibold text-slate-900">{application.applicantName}</p>
                          {isCrossStatusSearchMatch ? (
                            <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${getQueueStatusBadgeClass(application.status)}`}>
                              {getQueueStatusLabel(application.status)}
                            </span>
                          ) : normalizedStatus === "Pre-qualified" ? (
                            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20">
                              For Physical CTC
                            </span>
                          ) : normalizedStatus === "Withdrawn" ? (
                            <span className="inline-flex shrink-0 items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[10px] font-medium text-slate-600">
                              Withdrawn
                            </span>
                          ) : null}
                        </div>
                        <p
                          className="mt-0.5 truncate text-[11px] text-slate-500"
                          title={application.applicantEmail}
                        >
                          {application.applicantEmail}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-400">
                          {normalizeSkeapSchoolName(application.school) || "No school provided"}
                          {application.school && application.yearLevel ? " · " : ""}
                          {application.yearLevel || ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 self-start flex-col items-end gap-1 pt-0.5 text-right text-[11px] text-slate-400">
                        <span>{formatQueueDate(application.submittedAt)}</span>
                        <span>{getDigitallyScreenedCount(application)}/{CORE_UPLOAD_KEYS.length} screened</span>
                      </div>
                    </button>
                    );
                  })}

                  {!isQueueLoading && isQueueEmpty && (
                    <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-slate-400">
                      {isRemoteSearch
                        ? "No applications match this search."
                        : viewFilter === "withdrawn"
                          ? "No withdrawn applications."
                          : "No applications in this queue."}
                    </div>
                  )}
              </div>
              <div className="mt-auto shrink-0 border-t border-slate-200 bg-white p-3">
                {totalPages > 0 ? (
                  <div className="flex justify-center">
                    <AdminPaginationControls
                      page={visiblePage}
                      totalPages={totalPages}
                      onPageChange={(nextPage) => void handleQueuePageChange(nextPage)}
                      disabled={isQueueLoading || isFetchingNextPage}
                    />
                  </div>
                ) : (
                  <div className="py-2 text-center text-xs font-medium tabular-nums text-slate-600">
                    Page 0 of 0
                  </div>
                )}
              </div>
            </aside>

            <div className={`${showMobileDetails ? "flex" : "hidden lg:flex"} relative h-[calc(100vh-200px)] min-h-[500px] min-w-0 flex-1 flex-col items-stretch justify-start overflow-hidden bg-slate-50/50 lg:h-full lg:min-h-0`}>
              {selectedApplication ? (
                <div className="flex min-h-0 flex-1 flex-col">
                  <button
                    type="button"
                    onClick={() => setShowMobileDetails(false)}
                    className="inline-flex shrink-0 items-center gap-2 self-start px-5 pt-4 text-sm font-medium text-slate-500 transition-colors hover:text-slate-900 lg:hidden"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Back to Applicant Queue
                  </button>
                  <div className="shrink-0 border-b border-slate-200 bg-white/95 px-5 pt-4 backdrop-blur-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3 sm:items-center">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs uppercase tracking-[0.35em] text-slate-500">Application details</p>
                        <h2 className="mt-2 break-words text-xl font-semibold text-slate-950 sm:text-2xl">{selectedApplication.applicantName}</h2>
                        <p className="mt-1 break-all text-sm text-slate-600">{selectedApplication.applicantEmail}</p>
                      </div>
                      <div className="mt-3 flex w-full items-center gap-2 sm:mt-0 sm:w-auto">
                        <button
                          type="button"
                          onClick={() => setDocumentsModalApplication(toAdminApplicationDocumentsRecord(selectedApplication))}
                          title="Open Admin application and document viewer"
                          className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-cyan-700 bg-cyan-50 px-3 py-2 text-xs font-semibold text-cyan-900 shadow-sm transition-colors hover:bg-cyan-100 sm:flex-none"
                        >
                          <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                          <span>Review Documents</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowApplicationForm(true)}
                          title="Preview application form"
                          className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 sm:flex-none"
                        >
                          <Eye className="h-4 w-4" aria-hidden="true" />
                          <span>Preview<span className="hidden sm:inline"> Form</span></span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void download()}
                          disabled={isDownloadingPdf}
                          aria-busy={isDownloadingPdf}
                          title="Download Application (PDF)"
                          className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-cyan-700 bg-cyan-700 px-3 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:border-cyan-800 hover:bg-cyan-800 disabled:cursor-wait disabled:opacity-70 sm:flex-none"
                        >
                          {isDownloadingPdf ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <FileText className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>{isDownloadingPdf ? "Generating PDF..." : "Download Application (PDF)"}</span>
                        </button>
                      </div>
                    </div>
                    <div className="mt-3 mb-2 flex items-center gap-6 overflow-x-auto" role="tablist" aria-label="Application details sections">
                      {([
                        { id: "overview", label: "Overview" },
                        { id: "documents", label: "Documents & Files" },
                        { id: "activity", label: "Activity Log" },
                      ] as const).map((tab) => (
                        <button
                          key={tab.id}
                          id={`application-tab-${tab.id}`}
                          type="button"
                          role="tab"
                          aria-selected={activeTab === tab.id}
                          aria-controls={`application-panel-${tab.id}`}
                          onClick={() => setActiveTab(tab.id)}
                          className={`shrink-0 border-b-2 pb-2 text-sm font-bold transition-colors ${
                            activeTab === tab.id
                              ? "border-cyan-700 text-cyan-800"
                              : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700"
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={`custom-scroll mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col overflow-y-auto px-4 pb-6 md:px-6 ${
                    activeTab === "overview"
                        ? "pt-4"
                      : activeTab === "documents"
                      ? "pt-5"
                      : "gap-4 pt-4"
                  }`}>
                    {activeTab === "overview" && (
                      <div id="application-panel-overview" role="tabpanel" aria-labelledby="application-tab-overview" className="flex flex-col space-y-3.5">
                    <section className="overflow-visible rounded-2xl border border-slate-200 bg-white shadow-sm">
                      {selectedApplication.banWatchlistMatch ? (
                        <div
                          role="alert"
                          className="border-b border-rose-200 bg-rose-50 px-6 py-4 text-rose-950"
                        >
                          <p className="text-sm font-bold">
                            Ban Watchlist Match — verify before screening
                          </p>
                          <p className="mt-1 text-sm">
                            Potential identity match with {selectedApplication.banWatchlistMatch.fullName}
                            {selectedApplication.banWatchlistMatch.revokedAt
                              ? `, revoked ${formatDate(selectedApplication.banWatchlistMatch.revokedAt)}`
                              : ", revocation date not recorded"}
                            . Verify against the applicant’s uploaded PSA Birth Certificate before screening.
                          </p>
                          <p className="mt-1 text-xs text-rose-800">
                            Prior reason: {selectedApplication.banWatchlistMatch.reason || "No reason recorded"}
                          </p>
                        </div>
                      ) : null}
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
                        <h3 className="text-base font-semibold text-slate-900">Applicant profile</h3>
                        <div className="flex flex-wrap items-center gap-2">
                          {selectedApplication.priorRevocation ? (
                            <details className="group relative z-20">
                              <summary
                                title="View previous revocation details"
                                className="cursor-pointer list-none rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20 marker:hidden"
                              >
                                Prior Revocation
                              </summary>
                              <div className="absolute right-0 top-full z-20 mt-2 w-72 rounded-xl border border-amber-200 bg-white p-3 text-left shadow-lg">
                                <p className="text-xs font-semibold text-slate-900">Previous revocation</p>
                                <p className="mt-1 text-xs text-slate-600">
                                  Date: {selectedApplication.priorRevocation.revokedAt
                                    ? formatDate(selectedApplication.priorRevocation.revokedAt)
                                    : "Not recorded"}
                                </p>
                                <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-600">
                                  Reason: {selectedApplication.priorRevocation.reason || "No reason recorded"}
                                </p>
                              </div>
                            </details>
                          ) : null}
                          <span className={`shrink-0 ${applicantStatusBadgeClass}`}>
                            {applicantStatusLabel}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-col gap-4 p-5">
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                          <div className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Age</span>
                            <span className="text-sm font-medium text-slate-900">
                              {applicationDetails?.age != null ? `${applicationDetails.age} yrs` : "Not provided"}
                            </span>
                          </div>
                          <div className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Phone</span>
                            <span className="break-words text-sm font-medium text-slate-900">
                              {selectedApplication.applicantPhoneNumber || "Not provided"}
                            </span>
                          </div>
                          <div className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">OCR Grade Check</span>
                            <span className="break-words text-sm font-medium text-slate-900">
                              {getOcrGradeCheck(applicationDetails?.grades)}
                            </span>
                          </div>
                        </div>

                        <div className="py-3">
                          <hr className="border-slate-100" />
                        </div>

                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          <div className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">School / Institution</span>
                            <span className="break-words text-sm font-medium text-slate-900">
                              {normalizeSkeapSchoolName(selectedApplication.school) || "Not provided"}
                            </span>
                          </div>
                          <div className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Education / Course / Year</span>
                            <span className="break-words text-sm font-medium text-slate-900">
                              {[
                                applicationDetails?.educationLevel,
                                applicationDetails?.currentCourse === "N/A" ? undefined : applicationDetails?.currentCourse,
                                selectedApplication.yearLevel || applicationDetails?.yearLevel,
                              ]
                                .filter(Boolean)
                                .join(" • ") || "Not provided"}
                            </span>
                          </div>
                        </div>

                        <div className="py-3">
                          <hr className="border-slate-100" />
                        </div>

                        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                          <div className="flex flex-col gap-4">
                            <div className="flex flex-col gap-1">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Sitio / Address</span>
                              <span className="break-words text-sm font-medium text-slate-900">
                                {applicationDetails?.permanentAddress || "Not provided"}
                              </span>
                            </div>
                            <div className="flex flex-col gap-1">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">KK Voter Status</span>
                              <span className="text-sm font-medium text-slate-900">
                                {applicationDetails?.registeredSKVoter || "Not provided"}
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Estimated Household Income</span>
                            <span className="text-sm font-medium text-slate-900">
                              {applicationDetails?.totalFamilyMonthlyIncome || "Not provided"}
                            </span>
                          </div>
                          <div className="flex flex-col gap-4">
                            <div className="flex flex-col gap-1">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Submitted Date</span>
                              <span className="text-sm font-medium text-slate-900">{formatDate(selectedApplication.submittedAt)}</span>
                            </div>
                            <div className="flex flex-col gap-1">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Digitally Screened</span>
                              <span className="text-sm font-medium text-slate-900">{verifiedCount}/{verifyDocumentCount}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </section>

                    {isWithdrawn ? (
                      <div className="rounded-xl border border-slate-200 bg-slate-100/80 p-5" role="status">
                        <div className="flex items-start gap-3">
                          <X aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />
                          <div>
                            <h4 className="text-sm font-bold text-slate-800">Application withdrawn</h4>
                            <p className="mt-1 text-sm leading-relaxed text-slate-600">
                              Applicant withdrew on{" "}
                              {selectedApplication.withdrawnAt
                                ? formatDate(selectedApplication.withdrawnAt)
                                : "a date not recorded"}.
                            </p>
                            {selectedApplication.withdrawalReason ? (
                              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                                Withdrawal reason: {selectedApplication.withdrawalReason}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {isPreQualified ? (
                      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.04)]">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <span
                              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                                isPhysicalVerificationChecked
                                  ? "border-teal-200 bg-teal-50 text-[#0d5c75]"
                                  : "border-amber-200/70 bg-amber-50/80 text-amber-600"
                              }`}
                            >
                              <FileCheck2 className="h-5 w-5" aria-hidden="true" />
                            </span>
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                IN-PERSON VERIFICATION · ORDINANCE SEC. 5
                              </p>
                              <h4 className="text-sm font-semibold text-slate-900">
                                Physical CTC Verification
                              </h4>
                            </div>
                          </div>
                          <span
                            role="status"
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${
                              isPhysicalVerificationChecked
                                ? "border-teal-200 bg-teal-50 font-semibold text-[#0d5c75]"
                                : "border-amber-200/80 bg-amber-50/80 font-medium text-amber-700"
                            }`}
                          >
                            {isPhysicalVerificationChecked ? (
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {isPhysicalVerificationChecked
                              ? "Verified at Hall"
                              : "Awaiting Inspection"}
                          </span>
                        </div>
                        <p className="mt-3 text-xs leading-relaxed text-slate-500">
                          Final approval requires the applicant to present original or Certified True Copies (CTCs) of all uploaded requirements at Barangay Pico Hall.
                        </p>
                        <label
                          className={`mt-4 flex cursor-pointer select-none items-start gap-3.5 rounded-xl border p-3.5 transition-all ${
                            isPhysicalVerificationChecked
                              ? "border-[#0d5c75]/35 bg-teal-50/45"
                              : "border-slate-200/90 bg-slate-50/70 hover:border-[#0d5c75]/40 hover:bg-teal-50/20"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isPhysicalVerificationChecked}
                            onChange={(event) =>
                              setPhysicalVerificationApplicationId(
                                event.currentTarget.checked ? selectedApplication.id : null
                              )
                            }
                            disabled={isApproving}
                            className="peer sr-only"
                          />
                          <span
                            aria-hidden="true"
                            className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-transparent transition-all peer-checked:border-[#0d5c75] peer-checked:bg-[#0d5c75] peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-[#0d5c75] peer-focus-visible:ring-offset-2"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </span>
                          <span className="text-xs leading-snug text-slate-700 peer-checked:font-medium peer-checked:text-slate-900 sm:text-sm">
                            I confirm I have inspected and verified the applicant&apos;s physical Certified True Copies (CTCs) at Barangay Pico Hall.
                          </span>
                        </label>
                      </section>
                    ) : isApproved ? (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 shrink-0">
                            <CheckCircle className="h-5 w-5 text-emerald-600" />
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <h4 className="text-sm font-bold text-slate-900">
                              Application Approved &amp; Onboarded
                            </h4>
                            <p className="text-sm leading-relaxed text-slate-600">
                              {selectedApplication.application?.physicalDocumentsConfirmed
                                ? "The applicant presented authentic physical documents. Their application is approved and they have been provisioned as an active Grantee."
                                : "This application was approved before physical-document confirmation was recorded. The current record does not confirm whether the applicant presented Certified True Copies."}
                            </p>
                            <div className="mt-2">
                              <Link
                                href="/admin/grantees"
                                className="group inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 transition-colors hover:text-emerald-900"
                              >
                                <span>View in Grantee Directory</span>
                                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                              </Link>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : isWaitlisted ? (
                      <div className="flex flex-col gap-4 rounded-xl border border-amber-200/90 bg-amber-50/75 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3">
                          <Clock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                          <div className="max-w-xl space-y-0.5">
                            <h4 className="text-sm font-semibold text-amber-950">Application Waitlisted</h4>
                            <p className="text-xs leading-relaxed text-amber-900/90">
                              All scholarship slots were full when this application came in. Once a slot opens up, they’ll go through online screening and physical verification before final approval.
                            </p>
                          </div>
                        </div>
                        <Link
                          href="/admin/skeap-waitlist"
                          className="inline-flex shrink-0 items-center gap-1.5 pl-7 text-xs font-semibold whitespace-nowrap text-amber-800 transition-colors hover:text-amber-950 sm:pl-0"
                        >
                          View Waitlist <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    ) : null}
                      </div>
                    )}

                    {activeTab === "documents" && (
                      <div id="application-panel-documents" role="tabpanel" aria-labelledby="application-tab-documents">
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-5">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <p className="text-[10px] uppercase tracking-[0.3em] text-slate-500">Files</p>
                          <h2 className="mt-1 text-xl font-semibold text-slate-950">Online documents for digital screening</h2>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="rounded-full bg-slate-50 px-3 py-2 text-xs font-semibold uppercase tracking-[0.35em] text-slate-600">
                            {screenedCount}/{screenableDocuments.length}
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
                        <div className="divide-y divide-slate-200 bg-white">
                          {screenableDocuments.map((doc) => {
                            const docStatus = getDocumentReviewStatus(doc, selectedApplication?.messages ?? []);
                            const isResubmittedDoc = doc.updated || (selectedStatus === "Resubmitted" && docStatus === "Returned");
                            const badgeClass = isApproved && selectedApplication.application?.physicalDocumentsConfirmed
                              ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                              : isApproved
                              ? "border border-amber-200 bg-amber-50 text-amber-700"
                              : doc.verified
                              ? "border border-sky-200 bg-sky-50 text-sky-700"
                              : isResubmittedDoc
                              ? "bg-sky-50 text-sky-700 border border-sky-200"
                              : docStatus === "Returned"
                              ? "bg-red-50 text-red-600 border border-red-100"
                              : "bg-slate-100 text-slate-600 border border-slate-200";
                            const statusText = isApproved
                              ? selectedApplication.application?.physicalDocumentsConfirmed
                                ? "Physical copies confirmed"
                                : "Prior approval; physical status unrecorded"
                              : doc.verified
                                ? "Screened"
                                : isResubmittedDoc
                                  ? "Pending"
                                  : docStatus;
                            const needsManualReview = selectedApplication?.uploadGroups?.some(
                              (group) => group.key === doc.id && group.manualReview
                            ) ?? false;
                            const ocrStatusLabel = doc.verificationStatus === "AUTO_VERIFIED"
                              ? "OCR pre-screen passed"
                              : doc.verificationStatus === "PENDING_ADMIN_REVIEW"
                                ? "OCR pending review"
                                : null;

                            return (
                              <div key={doc.id} className="w-full">
                                <div className={`flex items-center gap-3 px-4 py-3 transition ${isReviewFinalized ? "" : "hover:bg-slate-50"}`}>
                                  <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                                    <div className="flex h-full w-full items-center justify-center bg-blue-50 text-blue-600">
                                      <FileText className="h-4 w-4" />
                                    </div>
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex min-w-0 items-center gap-2">
                                      <p className="truncate text-sm font-semibold text-slate-900">{doc.label}</p>
                                      {doc.updated ? (
                                        <span className="shrink-0 rounded-full bg-cyan-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-cyan-700 ring-1 ring-inset ring-cyan-200">
                                          Updated
                                        </span>
                                      ) : null}
                                      {doc.ocrNameStatus === "NAME_MISMATCH" &&
                                      (doc.id === SKEAP_UPLOAD_KEY.FAMILY_INCOME ||
                                        doc.id === SKEAP_UPLOAD_KEY.ENROLLMENT_CERT ||
                                        doc.id === SKEAP_UPLOAD_KEY.VOTER_CERTIFICATE) ? (
                                        <span className="shrink-0 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-rose-700">
                                          OCR Name Mismatch
                                        </span>
                                      ) : null}
                                      {!doc.verified && doc.ocrNameStatus === "FOR_VERIFICATION" ? (
                                        <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-700">
                                          For Verification
                                        </span>
                                      ) : null}
                                      {needsManualReview ? (
                                        <span className="shrink-0 rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-600">
                                          OCR manual review
                                        </span>
                                      ) : null}
                                      {ocrStatusLabel &&
                                      !(doc.verified && doc.verificationStatus === "PENDING_ADMIN_REVIEW") ? (
                                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${
                                          doc.verificationStatus === "AUTO_VERIFIED"
                                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                            : "border-amber-200 bg-amber-50 text-amber-700"
                                        }`}>
                                          {ocrStatusLabel}
                                        </span>
                                      ) : null}
                                    </div>
                                    <p className="truncate text-xs uppercase tracking-wider text-slate-500">
                                      {doc.updated && doc.fileName ? doc.fileName : getDocumentFormat(doc)}
                                    </p>
                                    {doc.ocrNameMessage ? (
                                      <p className="mt-1 text-xs leading-relaxed text-amber-800">{doc.ocrNameMessage}</p>
                                    ) : null}
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => openDocumentReview(doc.id, screenableDocuments)}
                                      title="View document"
                                      aria-label={`View ${doc.label}`}
                                      className="inline-flex items-center justify-center rounded-full border border-slate-200 bg-slate-100 p-1.5 text-slate-600 transition hover:bg-slate-200"
                                    >
                                      <Eye className="h-4 w-4" />
                                    </button>
                                    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${badgeClass}`}>
                                      {!isApproved && doc.verified ? (
                                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      ) : null}
                                      {statusText}
                                    </span>
                                  </div>
                                </div>
                                {!isResubmittedDoc && docStatus === "Returned" ? (
                                  <div className="ml-20 rounded-r-lg border-l-2 border-red-400 bg-slate-50/70 p-2.5 text-xs text-slate-600">
                                    <div className="flex items-center gap-2 font-semibold text-red-600">
                                      <span className="inline-flex h-2.5 w-2.5 rounded-full bg-red-600" />
                                      Reviewer Note:
                                    </div>
                                    <p className="mt-1 leading-5">{getDocumentInlineRemark(doc, selectedApplication?.messages ?? [])}</p>
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
                          {screenableDocuments.length === 0 ? (
                            <p className="px-4 py-8 text-center text-sm text-slate-500">
                              No documents match this OCR status.
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </div>
                      </div>
                    )}

                    {activeTab === "activity" && (
                      <div id="application-panel-activity" role="tabpanel" aria-labelledby="application-tab-activity" className="flex flex-col gap-4">
                    <div className={`flex h-[600px] max-h-[650px] min-h-[480px] flex-col overflow-hidden rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm ${isReviewFinalized ? "pb-4" : ""}`}>
                      <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-100 pb-4">
                        <div>
                          <p className="text-xs uppercase tracking-[0.35em] text-slate-500">Conversation</p>
                          <h2 className="mt-2 text-2xl font-semibold text-slate-950">Return notes & messages</h2>
                        </div>
                        <span className="rounded-full bg-slate-50 px-3 py-2 text-xs font-semibold uppercase tracking-[0.35em] text-slate-600">
                          {selectedApplication?.messages?.length ?? 0} messages
                        </span>
                      </div>

                      <div ref={activityMessagesContainerRef} className="custom-scroll mt-4 min-h-0 flex-1 overflow-y-auto pl-4 pr-2">
                        <div className="relative space-y-8 border-l-2 border-slate-100 pl-6">
                        {activityMessages.map((message) => {
                          const urls = extractUrls(message.text);
                          const textWithoutUrls = urls.reduce((text, url) => text.replace(url, ""), message.text).trim();
                          const isUploadEvent = isUploadedFilesSystemMessage(message.text);
                          const isResubmissionEvent = message.eventType === "RESUBMISSION";
                          const isSubmissionEvent = isSubmissionSystemMessage(message.text);
                          const eventLabel = message.role === "admin"
                            ? "Reviewer Note"
                            : isResubmissionEvent
                            ? "Applicant Resubmission"
                            : isUploadEvent
                            ? "Applicant Resubmission"
                            : isSubmissionEvent
                            ? "Application Submitted"
                            : "Applicant Message";

                          return (
                            <article key={message.id} className="relative min-w-0">
                              <span
                                aria-hidden="true"
                                className={`absolute -left-[31px] top-1 h-3 w-3 rounded-full ring-4 ring-white ${message.role === "admin" ? "bg-cyan-600" : "bg-slate-300"}`}
                              />
                              <div className="mb-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                                <span className="text-xs font-bold text-slate-900">{eventLabel}</span>
                                <time className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                                  {formatActivityTimestamp(message.createdAt)}
                                </time>
                              </div>
                              {(textWithoutUrls && !isUploadEvent && !isSubmissionEvent) && (
                                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                                  {textWithoutUrls}
                                </div>
                              )}
                              {(urls.length > 0 || (message.attachments?.length ?? 0) > 0) && (
                                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  {urls.map((url, urlIndex) => {
                                    const fileName = extractFileNameFromUrl(url);
                                    return (
                                      <button
                                        key={`${message.id}-url-${urlIndex}`}
                                        type="button"
                                        onClick={() => openDocumentReview(`url-${url}`)}
                                        title={`Preview ${fileName}`}
                                        aria-label={`Preview ${fileName}`}
                                        className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                                      >
                                        <Eye className="h-4 w-4 shrink-0 text-slate-400" />
                                        <span className="truncate">{fileName}</span>
                                      </button>
                                    );
                                  })}
                                  {message.attachments?.map((attachment, attachmentIndex) => (
                                    <button
                                      key={`${message.id}-${attachment.fileId}-${attachmentIndex}`}
                                      type="button"
                                      onClick={() => openDocumentReview(`url-${attachment.fileUrl}`)}
                                      title={`Preview ${attachment.documentLabel || attachment.fileName}`}
                                      aria-label={`Preview replaced document: ${attachment.documentLabel || attachment.fileName}`}
                                      className={`flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition ${
                                        isResubmissionEvent
                                          ? "border-cyan-200 bg-cyan-50/70 text-cyan-950 hover:bg-cyan-100/70"
                                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                      }`}
                                    >
                                      <Eye className="h-4 w-4 shrink-0 text-slate-400" />
                                      <span className="flex min-w-0 flex-1 flex-col">
                                        <span className="truncate">
                                          {attachment.documentLabel || attachment.fileName}
                                        </span>
                                        {isResubmissionEvent && attachment.documentLabel ? (
                                          <span className="truncate text-[10px] font-normal text-slate-500">
                                            {attachment.fileName}
                                          </span>
                                        ) : null}
                                      </span>
                                      {isResubmissionEvent ? (
                                        <span className="shrink-0 rounded-full bg-cyan-700 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
                                          Replaced
                                        </span>
                                      ) : null}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </article>
                          );
                        })}
                          <div ref={activityMessagesEndRef} aria-hidden="true" />
                        </div>

                      {!isReviewFinalized && attachedFileNotes.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-[0.35em] text-slate-500">Attached file notes</p>
                          <div className="custom-scroll max-h-32 space-y-2 overflow-y-auto pr-1">
                            {attachedFileNotes.map((attachment, index) => (
                              <div
                                key={`${attachment.fileId}-${attachment.fileUrl ?? index}-${index}`}
                                className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 transition hover:bg-slate-100"
                              >
                                <div className="flex h-8 w-8 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-100">
                                  <div className="flex h-full w-full items-center justify-center bg-blue-50 text-blue-600">
                                    <FileText className="h-4 w-4" />
                                  </div>
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-semibold text-slate-900">{attachment.fileName}</p>
                                  <p className="truncate text-xs text-slate-600">{attachment.adminRemark}</p>
                                </div>
                                {attachment.fileUrl ? (
                                  <button
                                    type="button"
                                    onClick={() => openDocumentReview(`url-${attachment.fileUrl}`)}
                                    className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-50"
                                  >
                                    View
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAttachedFileNotes((prev) => prev.filter((_, i) => i !== index));
                                  }}
                                  className="shrink-0 rounded-full p-1.5 text-slate-400 transition hover:bg-slate-200 hover:text-slate-600"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      </div>

                      {!isReviewFinalized && (
                        <div className="mt-4 shrink-0 border-t border-slate-100 pt-4">
                          <label htmlFor="reviewer-note" className="sr-only">Write a note to the applicant</label>
                          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-2 transition-all focus-within:border-slate-400 focus-within:bg-white">
                            <textarea
                              id="reviewer-note"
                              ref={noteTextareaRef}
                              value={messageDraft}
                              onChange={(event) => setMessageDraft(event.target.value)}
                              rows={2}
                              placeholder="Write a note to the applicant..."
                              className="w-full resize-none bg-transparent px-2 pt-1 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
                            />
                            <div className="flex items-center justify-between px-2 pb-1">
                              <span className="text-xs text-slate-400">Use clear, actionable feedback</span>
                              <button
                                type="button"
                                onClick={handleSendMessage}
                                disabled={!messageDraft.trim() && attachedFileNotes.length === 0}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <Send className="h-3.5 w-3.5" />
                                Send
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                    </div>
                    )}
                  </div>
                    {!isReviewFinalized ? (
                      <div className="sticky bottom-0 z-20 shrink-0 border-t border-slate-200 bg-white/95 px-4 py-4 backdrop-blur md:px-6">
                        <div className="mx-auto flex w-full max-w-4xl flex-col items-end gap-2.5">
                          {approvalError ? <p role="alert" className="w-full text-right text-sm text-rose-600">{approvalError}</p> : null}
                          {canPrequalify && !isFullyVerified ? (
                            <p className="w-full text-right text-sm text-amber-800">
                              Digitally screen all online documents ({verifiedCount}/{verifyDocumentCount}) before pre-qualifying.
                            </p>
                          ) : null}
                          <div className="flex w-full flex-nowrap items-center justify-end gap-3 overflow-x-auto">
                            <button
                              type="button"
                              onClick={() => {
                                setRejectError(null);
                                setShowRejectModal(true);
                              }}
                              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                              Reject Application
                            </button>
                            {canReturnForEdits ? (
                              <button
                                type="button"
                                onClick={openReturnModal}
                                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                              >
                                <CornerUpLeft className="h-4 w-4 shrink-0" />
                                Return for Edits
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={isPreQualified ? () => void handleApprove() : openPrequalifyDeadlineModal}
                              disabled={
                                isPrequalifying ||
                                isApproving ||
                                (isPreQualified
                                  ? physicalVerificationApplicationId !== selectedApplication.id
                                  : !canPrequalify || !isFullyVerified)
                              }
                              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              {isPrequalifying
                                ? "Pre-qualifying..."
                                : isApproving
                                  ? "Finalizing..."
                                  : isPreQualified
                                    ? isCapacityFull ? "Move to Waitlist" : "Final Approve & Grant"
                                    : "Pre-qualify Application"}
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : null}
                </div>
              ) : (
                <div className="flex min-h-[500px] flex-col items-center justify-center p-8 text-center">
                  <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                    <FileText className="h-6 w-6" />
                  </div>
                  <h3 className="mb-1 text-lg font-semibold text-slate-800">No Application Selected</h3>
                  <p className="max-w-sm text-sm leading-relaxed text-slate-500">
                    Choose an application from the queue on the left to inspect uploaded files, review details, and take action.
                  </p>
                </div>
              )}
            </div>
          </section>
        </main>
      </div>

      <SkeapApplicationFormModal
        isOpen={showApplicationForm}
        onClose={() => setShowApplicationForm(false)}
        application={selectedApplication?.application}
        downloadHref={`/api/applications/${selectedApplication?.id}/download`}
      />

      {documentsModalApplication ? (
        <AdminApplicationDocumentsModal
          key={documentsModalApplication.id}
          isOpen
          application={documentsModalApplication}
          onClose={() => setDocumentsModalApplication(null)}
        />
      ) : null}

      {downloadError ? (
        <FloatingFeedback
          message={downloadError}
          type="error"
          autoDismissMs={5000}
          onDismiss={() => setDownloadError(null)}
        />
      ) : null}

      {activeReviewFile ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 p-4 backdrop-blur-sm sm:p-6">
            <div className="flex h-full max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
              <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-cyan-700">
                    {isApproved ? "Archived Document Preview" : isWaitlisted ? "Waitlisted Document Preview" : "Document Review"}
                  </p>
                  <h2 className="mt-1 text-lg font-black text-slate-900">{activeReviewLabel}</h2>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void navigateToReviewIndex(activeReviewIndex - 1)}
                      disabled={
                        activeReviewIndex === 0 ||
                        isSavingReviewNote ||
                        isSavingDocumentVerification
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Prev
                    </button>
                    <span className="px-2 text-xs font-medium text-slate-500">
                      {activeReviewIndex + 1} of {activeReviewDocuments.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => void navigateToReviewIndex(activeReviewIndex + 1)}
                      disabled={
                        activeReviewIndex === activeReviewDocuments.length - 1 ||
                        isSavingReviewNote ||
                        isSavingDocumentVerification
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40"
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {activeReviewPreviewUrl && isValidPreviewUrl(activeReviewPreviewUrl) ? (
                    <a
                      href={activeReviewPreviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open document in a new tab"
                      aria-label="Open document in a new tab"
                      className="rounded-lg bg-slate-50 p-2 text-slate-400 transition-colors hover:text-slate-600"
                    >
                      <ArrowUpRight className="h-5 w-5" />
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveReviewFile(null);
                      setActiveReviewDocuments([]);
                      setActiveReviewIndex(0);
                      setActiveReviewApplicationId(null);
                      setReviewModalNote("");
                      setReviewModalError(null);
                      setReviewPreviewStatus(null);
                    }}
                    disabled={isSavingReviewNote || isSavingDocumentVerification}
                    title="Close preview"
                    aria-label="Close document preview"
                    className="ml-1 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-100/60 sm:flex-row">
                <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center overflow-auto p-4 sm:p-8">
                  <div className="w-full max-w-3xl shrink-0 overflow-hidden rounded-sm bg-white shadow-md ring-1 ring-slate-200">
                    {isReviewPreviewLoading ? (
                      <div className="flex h-[500px] flex-col items-center justify-center gap-3 text-sm text-slate-500">
                        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                        Loading document preview...
                      </div>
                    ) : activeReviewIsPdf &&
                      isValidPreviewUrl(activeReviewPreviewUrl) &&
                      activeReviewPreviewSource ? (
                      <iframe
                        src={activeReviewPreviewSource}
                        title="PDF preview"
                        className="h-[800px] w-full rounded-sm border-0 bg-white"
                        onLoad={() => setReviewPreviewStatus((current) =>
                          current?.applicationId === activeReviewApplicationId &&
                          current.url === activeReviewPreviewUrl
                            ? { ...current, status: "loaded" }
                            : current
                        )}
                        onError={() => setReviewPreviewStatus((current) =>
                          current?.applicationId === activeReviewApplicationId &&
                          current.url === activeReviewPreviewUrl
                            ? { ...current, status: "failed" }
                            : current
                        )}
                      />
                    ) : activeReviewIsImage &&
                      isValidPreviewUrl(activeReviewPreviewUrl) &&
                      activeReviewPreviewSource ? (
                      <img
                        src={activeReviewPreviewSource}
                        alt="Document preview"
                        className="h-auto w-full rounded-sm object-contain"
                        onLoad={() => setReviewPreviewStatus((current) =>
                          current?.applicationId === activeReviewApplicationId &&
                          current.url === activeReviewPreviewUrl
                            ? { ...current, status: "loaded" }
                            : current
                        )}
                        onError={() => setReviewPreviewStatus((current) =>
                          current?.applicationId === activeReviewApplicationId &&
                          current.url === activeReviewPreviewUrl
                            ? { ...current, status: "failed" }
                            : current
                        )}
                      />
                    ) : activeReviewPreviewUrl && isValidPreviewUrl(activeReviewPreviewUrl) ? (
                      <div className="flex flex-col items-center justify-center gap-4 px-6 py-14 text-center text-slate-700">
                        <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-slate-100 text-slate-600">
                          <FileText className="h-6 w-6" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-slate-900">Click to open live preview wrapper</p>
                          <p className="mt-2 max-w-xl text-xs text-slate-500">
                            This document cannot be rendered natively in-browser. Use the Office viewer for a richer preview experience.
                          </p>
                        </div>
                        <a
                          href={`https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(activeReviewPreviewUrl)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
                        >
                          <ArrowUpRight className="h-4 w-4" />
                          Open live preview
                        </a>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-4 px-6 py-14 text-center text-slate-700">
                        <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-slate-100 text-slate-600">
                          <FileText className="h-6 w-6" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-slate-900">Invalid preview URL</p>
                          <p className="mt-2 max-w-xl text-xs text-slate-500">
                            This document is not available for preview. Please confirm the uploaded file URL.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                  {activeReviewVerificationStatus ||
                  activeReviewOcrNameStatus ||
                  activeReviewOcrNameMessage ||
                  activeReviewNeedsManualReview ? (
                    <div className="mt-4 w-full max-w-3xl space-y-2 rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-700 shadow-sm">
                      <h4 className="font-bold uppercase tracking-wider text-slate-500">OCR review details</h4>
                      {activeReviewVerificationStatus === "AUTO_VERIFIED" ? (
                        <p>OCR pre-screen passed</p>
                      ) : activeReviewVerificationStatus === "PENDING_ADMIN_REVIEW" ? (
                        <p className="font-semibold text-amber-800">OCR pending review</p>
                      ) : null}
                      {activeReviewOcrNameStatus ? (
                        <p>
                          OCR name check: {activeReviewOcrNameStatus.replaceAll("_", " ").toLowerCase()}
                        </p>
                      ) : null}
                      {activeReviewNeedsManualReview ? <p>OCR manual review required</p> : null}
                      {activeReviewOcrNameMessage ? (
                        <p className="leading-relaxed text-amber-800">{activeReviewOcrNameMessage}</p>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {!isReviewFinalized && (
                  <aside className="flex min-h-0 max-h-[48%] w-full shrink-0 flex-col overflow-hidden border-t border-slate-200 bg-white sm:max-h-none sm:w-80 sm:border-l sm:border-t-0 sm:shadow-[-4px_0_15px_-3px_rgba(0,0,0,0.05)]">
                    <div className="shrink-0 space-y-3 border-b border-slate-100 p-5">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Document status</h4>
                      <button
                        type="button"
                        onClick={() => {
                          if (hasValidPreview && activeReviewFile) {
                            void toggleDocumentVerified(activeReviewFile);
                          }
                        }}
                        disabled={!hasValidPreview || isSavingReviewNote || isSavingDocumentVerification}
                        aria-describedby={!hasValidPreview ? "invalid-document-preview-help" : undefined}
                        className={`flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl px-4 py-2.5 text-xs font-semibold tracking-wide text-white shadow-sm transition-all duration-200 ease-out focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
                          activeReviewVerified
                            ? "border border-slate-800 bg-slate-900 shadow-slate-900/10 hover:bg-slate-800 hover:shadow-md"
                            : "bg-teal-600 shadow-teal-600/20 hover:bg-teal-500 hover:shadow-md hover:shadow-teal-600/30"
                        }`}
                      >
                        <span className={`flex h-5 w-5 items-center justify-center rounded-full ${
                          activeReviewVerified ? "bg-slate-800 text-slate-300" : "bg-teal-500 text-white"
                        }`}>
                          {activeReviewVerified ? (
                            <X className="h-3 w-3 stroke-[2.5]" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3 stroke-[2.5]" />
                          )}
                        </span>
                        <span>{activeReviewVerified ? "Remove digital-screening mark" : "Mark as Reviewed"}</span>
                      </button>
                      {!hasValidPreview ? (
                        <p id="invalid-document-preview-help" className="text-xs text-amber-700">
                          Cannot mark as screened until a valid document file is available.
                        </p>
                      ) : null}
                      {reviewModalError ? (
                        <p role="alert" className="text-xs text-red-600">{reviewModalError}</p>
                      ) : null}
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col gap-2 p-5">
                      <label htmlFor="document-admin-remarks" className="shrink-0 text-sm font-bold text-slate-900">Admin remarks</label>
                      <p className="mb-1 shrink-0 text-[11px] text-slate-500">
                        Saved remarks stay private until you return the application.
                      </p>
                      <textarea
                        id="document-admin-remarks"
                        value={reviewModalNote}
                        onChange={(e) => {
                          setReviewModalNote(e.target.value);
                          setReviewModalError(null);
                        }}
                        disabled={isSavingReviewNote || isSavingDocumentVerification}
                        placeholder="e.g., Document is blurry, please re-upload..."
                        className="min-h-0 w-full flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-[#0F3D5C] focus:ring-2 focus:ring-[#0F3D5C]/20"
                      />
                    </div>
                    <div className="shrink-0 border-t border-slate-100 bg-slate-50 p-5">
                      <button
                        type="button"
                        onClick={() => void handleSaveAndNextReviewNote()}
                        disabled={isSavingReviewNote || isSavingDocumentVerification}
                        className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isSavingReviewNote
                          ? "Saving..."
                          : activeReviewIndex < activeReviewDocuments.length - 1
                            ? "Save & Next"
                            : "Save & Finish"}
                      </button>
                    </div>
                  </aside>
                )}
              </div>
            </div>
        </div>
      ) : null}

      {showPrequalifyDeadlineModal && selectedApplication && !isPreQualified ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="prequalify-deadline-title"
            className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-xl"
          >
            <header className="flex items-center justify-between border-b border-slate-100 p-5">
              <div>
                <h3 id="prequalify-deadline-title" className="text-base font-bold text-slate-900">
                  Request Physical Verification
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Set the deadline for {selectedApplication.applicantName}&apos;s Barangay Pico Hall cross-matching.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPrequalifyDeadlineModal(false)}
                disabled={isPrequalifying}
                className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
                aria-label="Close physical verification deadline dialog"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </header>
            <div className="space-y-4 p-5">
              <label className="block">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Physical Verification Deadline <span className="font-medium normal-case text-slate-500">(Philippine Time)</span>
                </span>
                <input
                  type="datetime-local"
                  value={prequalificationDeadline}
                  onChange={(event) => setPrequalificationDeadline(event.currentTarget.value)}
                  disabled={isPrequalifying}
                  required
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-100 disabled:opacity-60"
                />
                <span className="mt-1 block text-xs text-slate-500">
                  Default: {defaultPhysicalVerificationDays} days from today at 5:00 PM Asia/Manila.
                </span>
              </label>
              <div className="rounded-xl border border-teal-100 bg-teal-50/60 p-4 text-sm leading-relaxed text-slate-700">
                {prequalificationDeadline ? (
                  buildPhysicalVerificationNoticeBody(
                    new Date(`${prequalificationDeadline}:00+08:00`),
                  )
                ) : (
                  "Choose a deadline to preview the physical cross-matching notice."
                )}
              </div>
              {approvalError ? (
                <p role="alert" className="text-sm text-rose-600">{approvalError}</p>
              ) : null}
            </div>
            <footer className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 p-5">
              <button
                type="button"
                onClick={() => setShowPrequalifyDeadlineModal(false)}
                disabled={isPrequalifying}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handlePrequalify()}
                disabled={!prequalificationDeadline || isPrequalifying}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0D4F6B] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0A3D54] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isPrequalifying ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                {isPrequalifying ? "Sending Notice..." : "Pre-qualify & Send Notice"}
              </button>
            </footer>
          </section>
        </div>
      ) : null}

      {showReturnModal && selectedApplication && canReturnForEdits ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="return-application-title"
            className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl"
          >
            <header className="flex items-center justify-between border-b border-slate-100 p-5">
              <h3 id="return-application-title" className="text-base font-bold text-slate-900">
                Return Application
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowReturnModal(false);
                  setReturnMessage("");
                  setReturnError(null);
                }}
                disabled={isReturning}
                className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
                aria-label="Close return application dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="space-y-4 p-5">
              <div className="rounded-lg border border-amber-100 bg-amber-50 p-3">
                <p className="text-xs leading-relaxed text-amber-800">
                  Returning the application changes its status to Returned and adds your correction instructions to the Activity Log.
                </p>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="return-corrections" className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Required Corrections <span className="text-rose-500">*</span>
                </label>
                <textarea
                  id="return-corrections"
                  value={returnMessage}
                  onChange={(event) => setReturnMessage(event.currentTarget.value)}
                  placeholder="Describe the corrections the applicant needs to make."
                  className="min-h-[120px] w-full resize-y rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
                  autoFocus
                  disabled={isReturning}
                  aria-invalid={Boolean(returnError)}
                  aria-describedby={returnError ? "return-corrections-error" : undefined}
                />
                {returnError ? (
                  <p id="return-corrections-error" role="alert" className="text-xs text-rose-600">
                    {returnError}
                  </p>
                ) : null}
              </div>
            </div>
            <footer className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 p-5">
              <button
                type="button"
                onClick={() => {
                  setShowReturnModal(false);
                  setReturnMessage("");
                  setReturnError(null);
                }}
                disabled={isReturning}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmReturn()}
                disabled={!returnMessage.trim() || isReturning}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isReturning ? "Returning..." : "Return Application"}
              </button>
            </footer>
          </section>
        </div>
      ) : null}

      {showRejectModal && !isReviewFinalized ? (
        <RejectApplicationModal
          applicantName={selectedApplication?.applicantName ?? "Applicant"}
          rejectionReason={rejectionReason}
          onReasonChange={setRejectionReason}
          onClose={() => {
            setShowRejectModal(false);
            setRejectionReason("");
            setRejectError(null);
          }}
          onConfirm={handleConfirmReject}
          submitting={isRejecting}
          error={rejectError}
        />
      ) : null}

    </div>
  );
}
