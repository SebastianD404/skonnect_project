"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@/lib/supabase/browser";
import { OFFICIAL_SITIOS } from "@/lib/kk";
import {
  isValidContactNumber,
  isValidNameInput,
  keepContactNumberDigits,
  removeNameNumbers,
} from "@/lib/kk-profiling-inputs";
import {
  DocumentUploadCard,
  type DocumentOCRKey,
  type DocumentOCRState,
  type DocumentVerificationState,
} from "@/app/components/DocumentOCRValidationExample";
import FormFieldLabel from "@/app/components/FormFieldLabel";
import { doesOcrTextMatchName } from "@/lib/ocrNameVerification";
import { compressImageForUpload } from "@/lib/image-compression";
import { ChevronDown, Eye, EyeOff, Info, MapPin } from "lucide-react";
import KkProfilingSuccessInterstitial from "@/app/programs/kk-profiling/KkProfilingSuccessInterstitial";
import {
  getPlaceOfBirthSuggestion,
  validatePlaceOfBirth,
} from "@/lib/place-of-birth-schema";

const initialForm = {
  lastName: "",
  firstName: "",
  middleInitial: "",
  sitio: "",
  barangay: "Pico",
  municipality: "La Trinidad",
  province: "Benguet",
  sex: "",
  age: "",
  birthDate: "",
  placeOfBirth: "",
  email: "",
  facebook: "",
  contactNumber: "",
  civilStatus: "",
  youthClassification: "",
  youthAgeGroup: "",
  workStatus: "",
  educationalBackground: "",
  registeredSKVoter: "",
  votedLastSK: "",
  registeredNationalVoter: "",
  attendedKKAssembly: "",
  assemblyTimes: "",
  noAssemblyReason: "",
  consent: false,
};

const KK_PROFILING_DRAFT_KEY = "skonnect:kk-profiling-draft";
const KK_PROFILING_FILES_DB = "skonnect-kk-profiling-files";
const KK_PROFILING_FILES_STORE = "documents";
const MAX_KK_PROFILING_PAYLOAD_BYTES = 4 * 1024 * 1024;
const FORM_DATA_PART_OVERHEAD_BYTES = 512;
type ProfilingDocumentKey = "photo" | "birthCertificate" | "front" | "back" | "residency";
type OcrFallbackSlot =
  | "certificateOfResidency"
  | "birthCertificate"
  | "validIdFront"
  | "validIdBack";
type OcrFallbackAttempts = Record<OcrFallbackSlot, number>;
type ProfilingField = keyof typeof initialForm;

const EMPTY_OCR_FALLBACK_ATTEMPTS: OcrFallbackAttempts = {
  certificateOfResidency: 0,
  birthCertificate: 0,
  validIdFront: 0,
  validIdBack: 0,
};
const OCR_FALLBACK_DOCUMENTS: Array<{
  slot: OcrFallbackSlot;
  documentKey: ProfilingDocumentKey;
}> = [
  { slot: "certificateOfResidency", documentKey: "residency" },
  { slot: "birthCertificate", documentKey: "birthCertificate" },
  { slot: "validIdFront", documentKey: "front" },
  { slot: "validIdBack", documentKey: "back" },
];
const OCR_FALLBACK_SLOT_BY_DOCUMENT: Partial<Record<ProfilingDocumentKey, OcrFallbackSlot>> = {
  residency: "certificateOfResidency",
  birthCertificate: "birthCertificate",
  front: "validIdFront",
  back: "validIdBack",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeOcrFallbackAttempts(value: unknown): OcrFallbackAttempts {
  const record = isRecord(value) ? value : {};
  const countFor = (key: OcrFallbackSlot) => {
    const count = record[key];
    return typeof count === "number" && Number.isSafeInteger(count) && count >= 0
      ? count
      : 0;
  };
  return {
    certificateOfResidency: countFor("certificateOfResidency"),
    birthCertificate: countFor("birthCertificate"),
    validIdFront: countFor("validIdFront"),
    validIdBack: countFor("validIdBack"),
  };
}

const PROFILING_VALIDATION_ORDER: ProfilingField[] = [
  "lastName",
  "firstName",
  "middleInitial",
  "sitio",
  "barangay",
  "municipality",
  "province",
  "sex",
  "birthDate",
  "placeOfBirth",
  "email",
  "facebook",
  "contactNumber",
  "civilStatus",
  "youthClassification",
  "youthAgeGroup",
  "workStatus",
  "educationalBackground",
  "registeredSKVoter",
  "votedLastSK",
  "registeredNationalVoter",
  "attendedKKAssembly",
  "assemblyTimes",
  "noAssemblyReason",
  "consent",
];

function getFormDataPayloadSize(formData: FormData) {
  let payloadSize = 0;
  let partCount = 0;

  formData.forEach((value) => {
    partCount += 1;
    payloadSize += typeof value === "string"
      ? new TextEncoder().encode(value).byteLength
      : value.size;
  });

  return payloadSize + partCount * FORM_DATA_PART_OVERHEAD_BYTES;
}

function openProfilingFilesDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(KK_PROFILING_FILES_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(KK_PROFILING_FILES_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveProfilingFile(key: ProfilingDocumentKey, file: File | null) {
  const db = await openProfilingFilesDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(KK_PROFILING_FILES_STORE, "readwrite");
    transaction.objectStore(KK_PROFILING_FILES_STORE).put(file, key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

async function loadProfilingFiles() {
  const db = await openProfilingFilesDb();
  const files = await Promise.all(
    (["photo", "birthCertificate", "front", "back", "residency"] as ProfilingDocumentKey[]).map(
      (key) =>
        new Promise<[ProfilingDocumentKey, File | null]>((resolve, reject) => {
          const request = db
            .transaction(KK_PROFILING_FILES_STORE, "readonly")
            .objectStore(KK_PROFILING_FILES_STORE)
            .get(key);
          request.onsuccess = () => resolve([key, request.result ?? null]);
          request.onerror = () => reject(request.error);
        })
    )
  );
  db.close();
  return Object.fromEntries(files) as Partial<Record<ProfilingDocumentKey, File | null>>;
}

async function clearProfilingFiles() {
  const db = await openProfilingFilesDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(KK_PROFILING_FILES_STORE, "readwrite");
    transaction.objectStore(KK_PROFILING_FILES_STORE).clear();
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

function computeAgeFromBirthDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) {
    return undefined;
  }

  const birthDate = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(birthDate.getTime())) {
    return undefined;
  }

  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth();
  const currentDay = now.getUTCDate();

  const birthYear = birthDate.getUTCFullYear();
  const birthMonth = birthDate.getUTCMonth();
  const birthDay = birthDate.getUTCDate();

  let age = currentYear - birthYear;
  if (currentMonth < birthMonth || (currentMonth === birthMonth && currentDay < birthDay)) {
    age -= 1;
  }

  return age;
}

function SelectWithChevron({
  children,
  className = "",
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select {...props} className={`w-full appearance-none ${className}`}>
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
        aria-hidden="true"
      />
    </div>
  );
}


export default function KKProfilingForm({
  showProfileRequiredNotice = false,
  isFromSkeap = false,
}: {
  showProfileRequiredNotice?: boolean;
  isFromSkeap?: boolean;
}) {
  const router = useRouter();
  const emailInputRef = useRef<HTMLInputElement>(null);
  const submissionFeedbackRef = useRef<HTMLDivElement>(null);
  const accountExistsRef = useRef<HTMLDivElement>(null);
  const postSubmitModalOpenRef = useRef(false);
  const [form, setForm] = useState(initialForm);
  const [submitting, setSubmitting] = useState(false);
  const [attemptsBySlot, setAttemptsBySlot] = useState<OcrFallbackAttempts>(
    EMPTY_OCR_FALLBACK_ATTEMPTS,
  );
  const attemptsBySlotRef = useRef(attemptsBySlot);
  const [message, setMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [validationErrorField, setValidationErrorField] = useState<string | null>(null);
  const [validationRedirectRequest, setValidationRedirectRequest] = useState(0);
  const [showConsentModal, setShowConsentModal] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [idFiles, setIdFiles] = useState<Partial<Record<ProfilingDocumentKey, File | null>>>({});
  const [documentVerificationState, setDocumentVerificationState] = useState<
    Record<ProfilingDocumentKey, DocumentVerificationState>
  >({
    photo: { status: "idle", errorMessage: null },
    birthCertificate: { status: "idle", errorMessage: null },
    front: { status: "idle", errorMessage: null },
    back: { status: "idle", errorMessage: null },
    residency: { status: "idle", errorMessage: null },
  });
  const [idHashCheckStatus, setIdHashCheckStatus] = useState<
    "idle" | "checking" | "verified" | "duplicate" | "error" | "unavailable"
  >("idle");
  const [frontIdError, setFrontIdError] = useState<string | null>(null);
  const idHashCheckGenerationRef = useRef(0);
  const [successRedirectTo, setSuccessRedirectTo] = useState(
    isFromSkeap ? "/youth/skeap/apply" : "/youth/dashboard",
  );
  const [accountExistsFallback, setAccountExistsFallback] = useState(false);
  const [magicLinkSent, setMagicLinkSent] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(true);
  const [hasLoadedDraft, setHasLoadedDraft] = useState(false);
  const [ocrValidationState, setOcrValidationState] = useState<Record<DocumentOCRKey, DocumentOCRState>>({
    front: { status: "idle", file: null },
    back: { status: "idle", file: null },
    residency: { status: "idle", file: null },
  });

  const areDocumentsReady = Object.values(ocrValidationState).every(
    (state) => state.status === "success" || state.status === "needs_review"
  );
  const hasHardDocumentError = Object.values(ocrValidationState).some(
    (state) =>
      state.status === "error" &&
      ["INVALID_IMAGE", "FILE_TOO_LARGE", "INVALID_FILE_FORMAT"].includes(state.errorCode ?? ""),
  );
  const isDocumentScanning = Object.values(documentVerificationState).some(
    (state) => state.status === "scanning",
  );
  const firstInvalidDocument = (
    ["photo", "birthCertificate", "front", "back", "residency"] as ProfilingDocumentKey[]
  ).find((key) => documentVerificationState[key].status === "error");
  const hasDocumentError = Boolean(firstInvalidDocument);
  const ocrFallbackDocuments = OCR_FALLBACK_DOCUMENTS
    .filter(({ documentKey }) =>
      documentVerificationState[documentKey].status === "manual_review_fallback",
    )
    .map(({ slot }) => slot);
  const manualReviewAvailable =
    !hasHardDocumentError &&
    !hasDocumentError &&
    (ocrFallbackDocuments.length > 0 ||
      Object.values(ocrValidationState).some((state) => state.manualReviewRequired));
  const frontVerificationError = frontIdError;
  const applicantFullName = [
    form.firstName.trim(),
    form.middleInitial.trim(),
    form.lastName.trim(),
  ].filter(Boolean).join(" ");

  useEffect(() => {
    const firstName = form.firstName.trim();
    const lastName = form.lastName.trim();
    setDocumentVerificationState((current) => {
      let changed = false;
      const next = { ...current };
      for (const key of ["birthCertificate", "front", "residency"] as const) {
        const state = current[key];
        if (
          state.status === "manual_review_fallback" ||
          !state.extractedText ||
          (state.status !== "verified" && state.reason !== "NAME_MISMATCH")
        ) {
          continue;
        }

        const nameMismatch = Boolean(firstName && lastName) &&
          !doesOcrTextMatchName(firstName, lastName, state.extractedText);
        const reason = nameMismatch ? "NAME_MISMATCH" as const : undefined;
        const errorMessage = reason
          ? applicantFullName
            ? `Name on file doesn't match ${applicantFullName}.`
            : "Name on file doesn't match your profile name."
          : null;
        const status = reason ? "error" as const : "verified" as const;
        if (
          state.status === status &&
          state.reason === reason &&
          state.errorMessage === errorMessage
        ) {
          continue;
        }
        next[key] = { ...state, status, reason, errorMessage };
        changed = true;
      }
      return changed ? next : current;
    });

    if (firstName && lastName) {
      for (const key of ["birthCertificate", "front", "residency"] as const) {
        const state = documentVerificationState[key];
        const slot = OCR_FALLBACK_SLOT_BY_DOCUMENT[key];
        if (
          slot &&
          state.reason === "NAME_MISMATCH" &&
          state.extractedText &&
          doesOcrTextMatchName(firstName, lastName, state.extractedText)
        ) {
          if (key === "front" || key === "residency") {
            setOcrValidationState((current) => {
              const ocrState = current[key];
              if (ocrState.status !== "error") return current;
              return {
                ...current,
                [key]: {
                  ...ocrState,
                  status: ocrState.manualReviewRequired ? "needs_review" : "success",
                  message: undefined,
                  errorCode: ocrState.manualReviewRequired ? ocrState.errorCode : undefined,
                },
              };
            });
          }
          resetOcrAttemptCount(slot);
        }
      }
    }
  }, [applicantFullName, documentVerificationState, form.firstName, form.lastName]);

  useEffect(() => {
    if (validationErrorField) {
      const target = document.getElementById(`kk-profile-${validationErrorField}`);
      if (target instanceof HTMLElement) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.focus({ preventScroll: true });
      }
      return;
    }

    const target = emailError
      ? emailInputRef.current
      : actionError || message
        ? submissionFeedbackRef.current
        : accountExistsFallback
          ? accountExistsRef.current
          : null;

    if (!target) return;

    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.focus({ preventScroll: true });
  }, [emailError, actionError, message, accountExistsFallback, validationErrorField, validationRedirectRequest]);

  useEffect(() => {
    let active = true;
    void loadProfilingFiles()
      .then((files) => {
        if (active && Object.values(files).some(Boolean)) {
          setIdFiles((current) => ({ ...current, ...files }));
        }
      })
      .catch((error) => console.warn("Unable to restore KK profiling documents", error));

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      const savedDraft = window.sessionStorage.getItem(KK_PROFILING_DRAFT_KEY);
      if (savedDraft) {
        const parsedDraft: unknown = JSON.parse(savedDraft);
        if (isRecord(parsedDraft)) {
          const restoredDraft = Object.fromEntries(
            Object.keys(initialForm)
              .filter((key) => key in parsedDraft)
              .map((key) => [key, parsedDraft[key]]),
          );
          setForm({ ...initialForm, ...restoredDraft });
          const restoredAttempts = normalizeOcrFallbackAttempts(parsedDraft.attemptsBySlot);
          attemptsBySlotRef.current = restoredAttempts;
          setAttemptsBySlot(restoredAttempts);
        }
      }
    } catch (error) {
      console.warn("Unable to restore KK profiling draft", error);
    } finally {
      setHasLoadedDraft(true);
    }
  }, []);

  useEffect(() => {
    if (!hasLoadedDraft) return;

    try {
      window.sessionStorage.setItem(
        KK_PROFILING_DRAFT_KEY,
        JSON.stringify({ ...form, attemptsBySlot }),
      );
    } catch (error) {
      console.warn("Unable to save KK profiling draft", error);
    }
  }, [attemptsBySlot, form, hasLoadedDraft]);

  // Check if user is already approved and redirect
  useEffect(() => {
    let mounted = true;

    async function checkApprovedProfile() {
      try {
        const sessionResponse = await fetch("/api/session", { cache: "no-store" });
        if (!sessionResponse.ok) {
          if (mounted) setIsCheckingStatus(false);
          return;
        }

        const sessionData = await sessionResponse.json();
        if (!sessionData.user) {
          if (mounted) setIsCheckingStatus(false);
          return;
        }
        if (typeof sessionData.user.email === "string" && mounted) {
          setForm((current) => ({ ...current, email: sessionData.user.email }));
        }

        const response = await fetch("/api/my/kk-profile", { cache: "no-store", credentials: "include" });
        if (!mounted) return;
        if (response.ok) {
          const data = await response.json();
          if (typeof data.profile?.placeOfBirth === "string") {
            setForm((current) => ({
              ...current,
              placeOfBirth: current.placeOfBirth.trim()
                ? current.placeOfBirth
                : data.profile.placeOfBirth,
            }));
          }
          const profileStatus = data.profile?.status || "";
          const isApprovedStatus = profileStatus.toLowerCase().includes("approved");
          const isRejectedStatus = profileStatus.toLowerCase().includes("rejected");

          if (
            (isApprovedStatus || isRejectedStatus) &&
            !postSubmitModalOpenRef.current
          ) {
            router.replace("/programs/kk-profiling/status");
            return;
          }
        }

        setIsCheckingStatus(false);
      } catch {
        if (mounted) setIsCheckingStatus(false);
      }
    }

    void checkApprovedProfile();

    return () => {
      mounted = false;
    };
  }, [router]);

  // ID file preview effect

  function getFieldValidationError(
    fieldName: ProfilingField,
    values: typeof initialForm = form,
  ) {
    const value = values[fieldName];

    if (fieldName === "lastName" || fieldName === "firstName" || fieldName === "middleInitial") {
      if (typeof value !== "string" || !value.trim()) return "This field is required.";
      if (!isValidNameInput(value.trim())) return "Use at least two letters.";
      return null;
    }
    if (fieldName === "placeOfBirth") return validatePlaceOfBirth(String(value ?? ""));
    if (fieldName === "contactNumber") {
      if (!String(value ?? "").trim()) return "This field is required.";
      return isValidContactNumber(String(value)) ? null : "Contact number can contain numbers only.";
    }
    if (fieldName === "email") {
      const email = String(value ?? "").trim();
      if (!email) return "This field is required.";
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? null : "Enter a valid email address.";
    }
    if (fieldName === "birthDate") {
      return values.birthDate && values.age ? null : "This field is required.";
    }
    if (fieldName === "assemblyTimes" && values.attendedKKAssembly !== "Yes") return null;
    if (fieldName === "noAssemblyReason" && values.attendedKKAssembly !== "No") return null;
    if (fieldName === "consent") return value ? null : "Please agree to the informed consent.";
    return typeof value === "string" && value.trim() ? null : "This field is required.";
  }

  function getFieldValidationErrors(values: typeof initialForm = form) {
    const errors: Record<string, string> = {};
    for (const fieldName of PROFILING_VALIDATION_ORDER) {
      const error = getFieldValidationError(fieldName, values);
      if (error) errors[fieldName] = error;
    }
    return errors;
  }

  function updateFieldError(fieldName: ProfilingField, values: typeof initialForm) {
    const error = getFieldValidationError(fieldName, values);
    setFieldErrors((current) => {
      const next = { ...current };
      if (error) next[fieldName] = error;
      else delete next[fieldName];
      return next;
    });
  }

  function handleFieldBlur(fieldName: ProfilingField) {
    setTouchedFields((current) => ({ ...current, [fieldName]: true }));
    updateFieldError(fieldName, form);
  }

  function getFieldErrorAttributes(fieldName: ProfilingField) {
    const hasError = Boolean(fieldErrors[fieldName]);
    return {
      "aria-invalid": hasError,
      "aria-describedby": hasError ? `kk-profile-${fieldName}-error` : undefined,
      "data-error": hasError ? "true" : undefined,
    };
  }

  function getFieldControlClass(fieldName: ProfilingField, className: string) {
    return `${className} ${fieldErrors[fieldName] ? "border-red-500 focus-visible:ring-red-500" : ""}`;
  }

  function renderFieldError(fieldName: ProfilingField) {
    const error = fieldErrors[fieldName];
    return error ? (
      <p id={`kk-profile-${fieldName}-error`} className="text-xs font-medium text-red-600 mt-1.5">
        {error}
      </p>
    ) : null;
  }

  function setField<K extends keyof typeof form>(key: K, value: typeof form[K]) {
    setValidationErrorField(null);
    if (key === "email") {
      setEmailError(null);
    }

    let nextForm = { ...form, [key]: value } as typeof form;
    if (key === "birthDate") {
      const birthDateValue = String(value);
      const computedAge = computeAgeFromBirthDate(birthDateValue);
      nextForm = {
        ...nextForm,
        birthDate: birthDateValue,
        age: computedAge !== undefined ? String(computedAge) : "",
      };
    }

    setForm(nextForm);
    const fieldName = String(key);
    if (touchedFields[fieldName] || fieldErrors[fieldName]) {
      updateFieldError(fieldName as ProfilingField, nextForm);
    }
    if (key === "attendedKKAssembly") {
      for (const dependentField of ["assemblyTimes", "noAssemblyReason"] as const) {
        if (touchedFields[dependentField] || fieldErrors[dependentField]) {
          updateFieldError(dependentField, nextForm);
        }
      }
    }
  }

  function normalizedMiddleInitial(value: string) {
    return value
      .replace(/[^a-zA-Z\s.'-]/g, "")
      .replace(/\s+/g, " ")
      .slice(0, 80);
  }

  function normalizeText(value: string) {
    return String(value)
      .trim()
      .toLowerCase()
      .replace(/[\u2018\u2019\u201C\u201D]/g, "'")
      .replace(/[^a-z0-9 ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function parseIsoDate(value: string) {
    const parts = String(value).split("-").map(Number);
    if (parts.length !== 3) return null;
    const [year, month, day] = parts;
    if (
      Number.isNaN(year) ||
      Number.isNaN(month) ||
      Number.isNaN(day) ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31
    ) {
      return null;
    }
    return new Date(Date.UTC(year, month - 1, day));
  }

  function parseDateCandidatesFromText(text: string) {
    const normalizedText = String(text)
      .replace(/[\u2018\u2019\u201C\u201D]/g, "'")
      .replace(/[^0-9\-\/\. ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const results: Date[] = [];

    const pushUniqueDate = (date: Date | null) => {
      if (!date || Number.isNaN(date.getTime())) return;
      const iso = date.toISOString();
      if (!results.some((existing) => existing.toISOString() === iso)) {
        results.push(date);
      }
    };

    const ymdRegex = /(?<!\d)(\d{4})[\/\-. ](\d{1,2})[\/\-. ](\d{1,2})(?!\d)/g;
    let match: RegExpExecArray | null;
    while ((match = ymdRegex.exec(normalizedText))) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        pushUniqueDate(new Date(Date.UTC(year, month - 1, day)));
      }
    }

    const mdyRegex = /(?<!\d)(\d{1,2})[\/\-. ](\d{1,2})[\/\-. ](\d{4})(?!\d)/g;
    while ((match = mdyRegex.exec(normalizedText))) {
      const first = Number(match[1]);
      const second = Number(match[2]);
      const year = Number(match[3]);

      const maybeMdy = first >= 1 && first <= 12 && second >= 1 && second <= 31
        ? new Date(Date.UTC(year, first - 1, second))
        : null;
      const maybeDmy = second >= 1 && second <= 12 && first >= 1 && first <= 31
        ? new Date(Date.UTC(year, second - 1, first))
        : null;

      pushUniqueDate(maybeMdy);
      if (maybeDmy && maybeDmy.toISOString() !== maybeMdy?.toISOString()) {
        pushUniqueDate(maybeDmy);
      }
    }

    return results;
  }

  function doesProfileBirthDateMatchIdText() {
    const profileDate = parseIsoDate(form.birthDate);
    if (!profileDate) {
      return true;
    }

    const idTexts = [ocrValidationState.front, ocrValidationState.back]
      .filter((state) => state.status === "success")
      .map((state) => state.text ?? "");

    const candidates = idTexts.flatMap((text) => parseDateCandidatesFromText(text));
    if (candidates.length === 0) {
      return true;
    }

    return candidates.some((date) => date.getTime() === profileDate.getTime());
  }

  function handleIdFileChange(field: keyof typeof idFiles, file: File | null) {
    void saveProfilingFile(field, file).catch((error) => console.warn("Unable to save KK profiling document", error));
    setIdFiles((current) => ({
      ...current,
      [field]: file,
    }));

    if (field !== "front") return;
    const generation = ++idHashCheckGenerationRef.current;
    setFrontIdError(null);
    if (!file) {
      setIdHashCheckStatus("idle");
      return;
    }

    setIdHashCheckStatus("checking");
    void (async () => {
      try {
        const digest = await window.crypto.subtle.digest("SHA-256", await file.arrayBuffer());
        const hash = Array.from(new Uint8Array(digest), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
        const response = await fetch("/api/kk-profiling/check-id-hash", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hash }),
        });
        const result: unknown = await response.json();
        if (!response.ok) {
          const responseError =
            typeof result === "object" &&
            result !== null &&
            "error" in result &&
            typeof result.error === "string"
              ? result.error
              : `HTTP ${response.status}`;
          if ([401, 403, 404].includes(response.status)) {
            if (generation !== idHashCheckGenerationRef.current) return;
            console.warn(
              `KK profiling ID uniqueness check rejected (${response.status}): ${responseError}`,
            );
            setIdHashCheckStatus("error");
            setFrontIdError("Could not verify ID. Please try again.");
            return;
          }
          throw new Error(`ID uniqueness check failed (${response.status}): ${responseError}`);
        }
        if (typeof result !== "object" || result === null) {
          throw new Error("ID uniqueness check returned an invalid response.");
        }
        const payload = result as { isDuplicate?: unknown };
        if (generation !== idHashCheckGenerationRef.current) return;
        if (payload.isDuplicate === true) {
          setIdHashCheckStatus("duplicate");
          setFrontIdError("This ID was already submitted under another account. Upload your own valid ID.");
          void saveProfilingFile("front", null).catch((error) =>
            console.warn("Unable to remove duplicate KK profiling document", error),
          );
          return;
        }
        if (payload.isDuplicate !== false) {
          throw new Error("ID uniqueness check returned an invalid result.");
        }
        setIdHashCheckStatus("verified");
      } catch (error) {
        if (generation !== idHashCheckGenerationRef.current) return;
        console.warn("KK profiling ID uniqueness check failed; submission will recheck it.", error);
        setIdHashCheckStatus("unavailable");
        setFrontIdError("Could not verify ID. Please try again.");
      }
    })();
  }

  function removeIdFile(field: keyof typeof idFiles) {
    void saveProfilingFile(field, null).catch((error) => console.warn("Unable to remove KK profiling document", error));
    setIdFiles((current) => ({
      ...current,
      [field]: null,
    }));
  }

  function updateOcrAttemptCount(slot: OcrFallbackSlot, count: number) {
    const next = { ...attemptsBySlotRef.current, [slot]: count };
    attemptsBySlotRef.current = next;
    setAttemptsBySlot(next);
  }

  function recordFailedOcrAttempt(
    slot: OcrFallbackSlot,
    reason: NonNullable<DocumentVerificationState["reason"]>,
  ) {
    if (!["NAME_MISMATCH", "INVALID_DOCUMENT", "UNREADABLE"].includes(reason)) {
      return attemptsBySlotRef.current[slot];
    }
    const nextAttempts = attemptsBySlotRef.current[slot] + 1;
    updateOcrAttemptCount(slot, nextAttempts);
    return nextAttempts;
  }

  function resetOcrAttemptCount(slot: OcrFallbackSlot) {
    if (attemptsBySlotRef.current[slot] === 0) return;
    updateOcrAttemptCount(slot, 0);
  }

  function updateOcrDocumentState(key: DocumentOCRKey, state: DocumentOCRState) {
    setOcrValidationState((current) => ({ ...current, [key]: state }));
  }

  function updateDocumentVerificationState(
    key: ProfilingDocumentKey,
    state: DocumentVerificationState,
  ) {
    const slot = OCR_FALLBACK_SLOT_BY_DOCUMENT[key];
    if (state.status === "verified" && slot) {
      resetOcrAttemptCount(slot);
    }
    setDocumentVerificationState((current) => ({ ...current, [key]: state }));
  }

  function getDocumentFailureMessage(key: ProfilingDocumentKey) {
    const state = documentVerificationState[key];
    if (state.reason === "NAME_MISMATCH") {
      return applicantFullName
        ? `Name on file doesn't match ${applicantFullName}.`
        : "Name on file doesn't match your profile name.";
    }
    if (state.reason === "UNREADABLE") {
      return "Text is unclear. Upload a clearer photo or scan.";
    }
    return state.errorMessage ?? "Please upload a valid document.";
  }

  async function handleTriggerMagicLink(email: string) {
    if (!email.trim()) {
      setMessage("Please enter your email to receive a one-time access link.");
      return;
    }

    try {
      setMessage(null);
      setMagicLinkSent(false);
      const browserSupabase = createBrowserClient();
      const { error } = await browserSupabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: `${window.location.origin}/login?next=${encodeURIComponent(successRedirectTo)}`,
        },
      });

      if (error) {
        console.error("Magic link send failed", error.message);
        setMessage("Unable to send the access link. Please try again.");
      } else {
        setMagicLinkSent(true);
        setMessage("A one-time access link has been sent to your email.");
      }
    } catch (error) {
      console.error("Magic link send failed", error);
      setMessage("Unable to send the access link. Please try again.");
    }
  }

  function validate(manualReview = false): { label: string; message: string } | null {
    if (idHashCheckStatus === "checking") {
      return {
        label: "Valid ID (Front and Back)",
        message: "Please wait while we verify your ID document.",
      };
    }
    if (firstInvalidDocument) {
      return {
        label: "Documents",
        message: getDocumentFailureMessage(firstInvalidDocument),
      };
    }
    if (hasHardDocumentError) {
      return {
        label: "Documents",
        message: "Replace the invalid document before submitting.",
      };
    }
    if (!idFiles.front) {
      return { label: "Valid ID (Front)", message: "Upload the front side of a valid ID." };
    }
    if (!idFiles.back) {
      return { label: "Valid ID (Back)", message: "Upload the back side of a valid ID." };
    }

    if (!idFiles.residency) {
      return {
        label: "Certificate of Residency",
        message: "Upload a Barangay Pico Certificate of Residency.",
      };
    }

    if (!idFiles.photo) {
      return { label: "Profile Picture", message: "Upload a clear 2x2 ID photo." };
    }

    if (!idFiles.birthCertificate) {
      return { label: "Birth Certificate", message: "Upload a valid Birth Certificate." };
    }

    if (!areDocumentsReady && !manualReview) {
      return {
        label: "Documents",
        message: "Complete each document check or submit the ID images for SK Admin verification.",
      };
    }

    if (!manualReview && !doesProfileBirthDateMatchIdText()) {
      return { label: "Valid ID (Front and Back)", message: "Your birthdate does not match the birthdate on your ID." };
    }

    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const manualReview = manualReviewAvailable;
    setMessage(null);
    setActionError(null);
    setEmailError(null);
    setAccountExistsFallback(false);
    setMagicLinkSent(false);
    setValidationErrorField(null);

    if (isDocumentScanning) {
      setMessage("Please wait until document scanning is complete.");
      return;
    }
    if (
      idHashCheckStatus === "checking" ||
      idHashCheckStatus === "duplicate" ||
      idHashCheckStatus === "error"
    ) {
      document.getElementById("kk-document-front")?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      return;
    }
    if (firstInvalidDocument) {
      setMessage(getDocumentFailureMessage(firstInvalidDocument));
      document.getElementById(`kk-document-${firstInvalidDocument}`)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      return;
    }

    const errors = getFieldValidationErrors();
    setFieldErrors(errors);
    setTouchedFields(Object.fromEntries(PROFILING_VALIDATION_ORDER.map((field) => [field, true])));
    const firstInvalidField = PROFILING_VALIDATION_ORDER.find((field) => errors[field]);
    if (firstInvalidField) {
      setValidationErrorField(firstInvalidField);
      setValidationRedirectRequest((current) => current + 1);
      return;
    }

    setValidationErrorField(null);
    const err = validate(manualReview);
    if (err) {
      setMessage(`${err.label}: ${err.message}`);
      return;
    }

    setSubmitting(true);
    try {
      const fullName = [form.firstName.trim(), form.middleInitial.trim(), form.lastName.trim()]
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();

      const address = [form.sitio.trim(), form.barangay.trim(), form.municipality.trim(), form.province.trim()]
        .filter(Boolean)
        .join(", ");

      // Create FormData for submission with files
      const formData = new FormData();
      
      // Add all form fields
      formData.append("lastName", form.lastName);
      formData.append("firstName", form.firstName);
      formData.append("middleInitial", form.middleInitial);
      formData.append("sitio", form.sitio);
      formData.append("barangay", form.barangay);
      formData.append("municipality", form.municipality);
      formData.append("province", form.province);
      formData.append("sex", form.sex);
      formData.append("age", form.age);
      formData.append("birthDate", form.birthDate);
      formData.append("placeOfBirth", form.placeOfBirth);
      formData.append("email", form.email);
      formData.append("facebook", form.facebook);
      formData.append("contactNumber", form.contactNumber);
      formData.append("civilStatus", form.civilStatus);
      formData.append("youthClassification", form.youthClassification);
      formData.append("youthAgeGroup", form.youthAgeGroup);
      formData.append("workStatus", form.workStatus);
      formData.append("educationalBackground", form.educationalBackground);
      formData.append("registeredSKVoter", form.registeredSKVoter);
      formData.append("votedLastSK", form.votedLastSK);
      formData.append("registeredNationalVoter", form.registeredNationalVoter);
      formData.append("attendedKKAssembly", form.attendedKKAssembly);
      formData.append("assemblyTimes", form.assemblyTimes);
      formData.append("noAssemblyReason", form.noAssemblyReason);
      formData.append("consent", String(form.consent));
      formData.append("fullName", fullName);
      formData.append("address", address);
      formData.append("requires_manual_review", String(manualReview));
      formData.append("manualReview", String(manualReview));
      formData.append("ocrFallbackDocuments", JSON.stringify(ocrFallbackDocuments));
      formData.append(
        "ocrDiagnostics",
        JSON.stringify({
          failedAttempts: attemptsBySlot,
          documents: {
            front: {
              status: ocrValidationState.front.status,
              errorCode: ocrValidationState.front.errorCode ?? null,
            },
            back: {
              status: ocrValidationState.back.status,
              errorCode: ocrValidationState.back.errorCode ?? null,
            },
            residency: {
              status: ocrValidationState.residency.status,
              errorCode: ocrValidationState.residency.errorCode ?? null,
            },
          },
        }),
      );

      const fileEntries = [
        { field: "frontFile", file: idFiles.front },
        { field: "backFile", file: idFiles.back },
        { field: "residencyFile", file: idFiles.residency },
        { field: "photoFile", file: idFiles.photo },
        { field: "birthCertificateFile", file: idFiles.birthCertificate },
      ];
      let compressedFiles: Array<{ field: string; file: File }>;
      try {
        compressedFiles = await Promise.all(
          fileEntries.map(async ({ field, file }) => {
            if (!file) throw new Error("A required document is missing.");
            return {
              field,
              file: await compressImageForUpload(file),
            };
          }),
        );
      } catch (compressionError) {
        console.error("KK profiling document compression failed", compressionError);
        setActionError(
          "Unable to process one of the selected images. Please choose another image and try again.",
        );
        return;
      }

      for (const { field, file } of compressedFiles) {
        formData.append(field, file, file.name);
      }
      if (idFiles.front) {
        const digest = await window.crypto.subtle.digest("SHA-256", await idFiles.front.arrayBuffer());
        const originalIdHash = Array.from(new Uint8Array(digest), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
        formData.append("idDocumentHash", originalIdHash);
      }

      if (getFormDataPayloadSize(formData) > MAX_KK_PROFILING_PAYLOAD_BYTES) {
        setActionError(
          "Total uploaded file size is too large for server processing. Please upload smaller files.",
        );
        return;
      }

      const res = await fetch("/api/programs/kk-profiling/register-with-id", {
        method: "POST",
        credentials: "same-origin",
        body: formData,
      });

      const rawText = await res.text();
      let data: Record<string, unknown> | null = null;
      try {
        const parsed: unknown = JSON.parse(rawText);
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>;
        }
      } catch {
        data = null;
      }

      if (res.ok) {
        if (!data) {
          setActionError("The server returned an unexpected response. Please try again.");
          return;
        }
        setForm(initialForm);
        window.sessionStorage.removeItem(KK_PROFILING_DRAFT_KEY);
        void clearProfilingFiles().catch((error) => console.warn("Unable to clear KK profiling documents", error));
        setIdFiles({
          photo: null,
          birthCertificate: null,
          front: null,
          back: null,
          residency: null,
        });
        setDocumentVerificationState({
          photo: { status: "idle", errorMessage: null },
          birthCertificate: { status: "idle", errorMessage: null },
          front: { status: "idle", errorMessage: null },
          back: { status: "idle", errorMessage: null },
          residency: { status: "idle", errorMessage: null },
        });
        attemptsBySlotRef.current = EMPTY_OCR_FALLBACK_ATTEMPTS;
        setAttemptsBySlot(EMPTY_OCR_FALLBACK_ATTEMPTS);
        setOcrValidationState({
          front: { status: "idle", file: null },
          back: { status: "idle", file: null },
          residency: { status: "idle", file: null },
        });
        setMessage(null);
        setSuccessRedirectTo(
          isFromSkeap ? "/youth/skeap/apply" : "/youth/dashboard",
        );
        postSubmitModalOpenRef.current = true;
        setShowSuccessModal(true);
      } else {
        const responseError = res.status === 413
          ? "Total uploaded file size is too large for server processing. Please upload smaller files."
          : typeof data?.error === "string"
            ? data.error
            : res.status === 504
              ? "The server took too long to process your application. Please try again."
              : "The server returned an unexpected response. Please try again.";
        if (data?.emailAlreadyRegistered === true) {
          setEmailError(
            (typeof data.error === "string" && data.error) ||
              "This email is already registered. Please log in instead."
          );
          return;
        }

        if (data?.accountExists === true) {
          setAccountExistsFallback(true);
          setMessage("");
          return;
        }

        setActionError(responseError);
      }
    } catch (error) {
      console.error("KK profiling submission failed", error);
      setActionError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      {isCheckingStatus ? (
        <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#FAFBFC] via-[#F5F7FB] to-[#F0F4FA]">
          <div className="text-center">
            <div className="inline-flex h-12 w-12 animate-spin rounded-full border-4 border-slate-300 border-t-teal-600 mb-4"></div>
            <p className="text-sm text-slate-600">Loading...</p>
          </div>
        </div>
      ) : (
        <>
        <form noValidate onSubmit={handleSubmit} className="grid gap-x-4 gap-y-2 [&_label]:gap-1.5">
          <fieldset disabled={submitting || showSuccessModal} className="contents">
          <h3 className="text-xl font-bold text-slate-900">Katipunan ng Kabataan (KK) Profiling — Registration</h3>
          <p className="text-xs text-slate-500">
            Fields marked with <span className="font-semibold text-rose-600">*</span> are required.
          </p>
          {isFromSkeap ? (
            <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
              Please complete your KK Profile first before applying for SKEAP.
            </p>
          ) : showProfileRequiredNotice ? (
            <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
              Complete your one-time KK Profile here to verify your Barangay residency and unlock SK programs and SKEAP applications.
            </p>
          ) : null}
          {actionError || message ? (
            <div
              ref={submissionFeedbackRef}
              tabIndex={-1}
              aria-live={actionError ? "assertive" : "polite"}
              className={`max-w-2xl rounded-xl border px-4 py-3 text-sm leading-relaxed focus:outline-none focus-visible:ring-2 ${
                magicLinkSent
                  ? "border-teal-200 bg-teal-50 text-teal-800 focus-visible:ring-teal-500"
                  : "border-rose-200 bg-rose-50 text-rose-800 focus-visible:ring-rose-500"
              }`}
            >
              {actionError ? <p role="alert">{actionError}</p> : null}
              {message ? <p role="status">{message}</p> : null}
            </div>
          ) : null}

      <div className="flex flex-col gap-6">
        <div className="relative rounded-lg border bg-slate-50 p-4 text-sm text-slate-700">
          <div className="min-w-0 pr-24">
            <strong>Informed Consent</strong>
            <p className="mt-2">Your registered KK profile details, including identity and birth details, are securely stored in the Barangay Pico Youth Registry and used to auto-fill official Sangguniang Kabataan program applications such as SKEAP, in accordance with the Data Privacy Act of 2012 (RA 10173). Participation is voluntary. No monetary compensation will be provided.</p>
          </div>
          <div className="absolute bottom-2 right-2">
            <button type="button" onClick={() => setShowConsentModal(true)} className="text-sm underline text-slate-700 transition duration-200 hover:text-slate-900 hover:bg-slate-100 hover:no-underline rounded-md px-2 py-1">View full consent</button>
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <div>
            <h3 className="border-b border-slate-200 pb-2 text-lg font-bold text-slate-900">PART I: Profile</h3>
            <p className="mt-2 text-sm text-slate-500">
              Please ensure the accuracy of your responses by providing truthful and complete information in all required fields.
            </p>
          </div>

      <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-3">
        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Last Name</FormFieldLabel>
          <input
            id="kk-profile-lastName"
            name="lastName"
            value={form.lastName}
            onChange={(e) => setField("lastName", removeNameNumbers(e.target.value))}
            onBlur={() => handleFieldBlur("lastName")}
            minLength={2}
            required
            {...getFieldErrorAttributes("lastName")}
            className={getFieldControlClass("lastName", "w-full rounded-lg border px-3 py-2")}
          />
          {renderFieldError("lastName")}
        </label>

        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">First Name</FormFieldLabel>
          <input
            id="kk-profile-firstName"
            name="firstName"
            value={form.firstName}
            onChange={(e) => setField("firstName", removeNameNumbers(e.target.value))}
            onBlur={() => handleFieldBlur("firstName")}
            minLength={2}
            required
            {...getFieldErrorAttributes("firstName")}
            className={getFieldControlClass("firstName", "w-full rounded-lg border px-3 py-2")}
          />
          {renderFieldError("firstName")}
        </label>

        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Middle Name</FormFieldLabel>
          <input
            id="kk-profile-middleInitial"
            name="middleInitial"
            value={form.middleInitial}
            onChange={(e) => setField("middleInitial", normalizedMiddleInitial(e.target.value))}
            onBlur={() => handleFieldBlur("middleInitial")}
            maxLength={80}
            minLength={2}
            required
            {...getFieldErrorAttributes("middleInitial")}
            className={getFieldControlClass("middleInitial", "w-full rounded-lg border px-3 py-2")}
          />
          {renderFieldError("middleInitial")}
        </label>
      </div>

      <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Sitio</FormFieldLabel>
          <SelectWithChevron id="kk-profile-sitio" name="sitio" value={form.sitio} onChange={(e) => setField("sitio", e.target.value)} onBlur={() => handleFieldBlur("sitio")} required {...getFieldErrorAttributes("sitio")} className={getFieldControlClass("sitio", "w-full rounded-lg border pl-3 pr-10 py-2")}>
            <option value="">Select sitio</option>
            {OFFICIAL_SITIOS.map((sitio) => (
              <option key={sitio} value={sitio}>{sitio}</option>
            ))}
          </SelectWithChevron>
          {renderFieldError("sitio")}
        </label>

        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Barangay</FormFieldLabel>
          <input id="kk-profile-barangay" name="barangay" value={form.barangay} readOnly required aria-required="true" {...getFieldErrorAttributes("barangay")} className={getFieldControlClass("barangay", "w-full rounded-lg border bg-slate-100 px-3 py-2")} />
          {renderFieldError("barangay")}
        </label>
      </div>

      <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Municipality</FormFieldLabel>
          <input id="kk-profile-municipality" name="municipality" value={form.municipality} readOnly required aria-required="true" {...getFieldErrorAttributes("municipality")} className={getFieldControlClass("municipality", "w-full rounded-lg border bg-slate-100 px-3 py-2")} />
          {renderFieldError("municipality")}
        </label>

        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Province</FormFieldLabel>
          <input id="kk-profile-province" name="province" value={form.province} readOnly required aria-required="true" {...getFieldErrorAttributes("province")} className={getFieldControlClass("province", "w-full rounded-lg border bg-slate-100 px-3 py-2")} />
          {renderFieldError("province")}
        </label>
      </div>

      <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-3">
        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Sex</FormFieldLabel>
          <SelectWithChevron id="kk-profile-sex" name="sex" value={form.sex} onChange={(e) => setField("sex", e.target.value)} onBlur={() => handleFieldBlur("sex")} required {...getFieldErrorAttributes("sex")} className={getFieldControlClass("sex", "w-full rounded-lg border pl-3 pr-10 py-2")}>
            <option value="">Select</option>
            <option>Male</option>
            <option>Female</option>
          </SelectWithChevron>
          {renderFieldError("sex")}
        </label>

        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Birth Date</FormFieldLabel>
          <input
            id="kk-profile-birthDate"
            name="birthDate"
            type="date"
            min="1995-01-01"
            max={`${new Date().getFullYear()}-12-31`}
            value={form.birthDate}
            onChange={(event) => {
              setField("birthDate", event.target.value);
            }}
            onBlur={() => handleFieldBlur("birthDate")}
            required
            {...getFieldErrorAttributes("birthDate")}
            className={getFieldControlClass("birthDate", "w-full rounded-lg border px-3 py-2")}
          />
          {renderFieldError("birthDate")}
        </label>

        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Age</FormFieldLabel>
          <input
            type="number"
            min={0}
            value={form.age}
            readOnly
            required
            aria-required="true"
            aria-readonly="true"
            className="w-full rounded-lg border bg-slate-100 px-3 py-2 text-slate-700"
          />
        </label>
      </div>

      <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Place of Birth</FormFieldLabel>
          <input
            id="kk-profile-placeOfBirth"
            name="placeOfBirth"
            value={form.placeOfBirth}
            onChange={(event) => setField("placeOfBirth", event.target.value)}
            onBlur={() => handleFieldBlur("placeOfBirth")}
            placeholder="e.g., Baguio City or La Trinidad, Benguet"
            required
            aria-required="true"
            {...getFieldErrorAttributes("placeOfBirth")}
            className={getFieldControlClass("placeOfBirth", "w-full rounded-lg border px-3 py-2")}
          />
          {fieldErrors.placeOfBirth ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p id="kk-profile-placeOfBirth-error" className="text-xs font-medium text-red-600 mt-1.5">
                {fieldErrors.placeOfBirth}
              </p>
              {getPlaceOfBirthSuggestion(form.placeOfBirth) ? (
                <button
                  type="button"
                  onClick={() => {
                    const suggestion = getPlaceOfBirthSuggestion(form.placeOfBirth);
                    if (!suggestion) return;
                    setField("placeOfBirth", suggestion);
                    setFieldErrors((current) => {
                      const next = { ...current };
                      delete next.placeOfBirth;
                      return next;
                    });
                  }}
                  className="mt-1.5 inline-flex rounded-full border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-50 active:scale-[0.98]"
                >
                  Use &quot;{getPlaceOfBirthSuggestion(form.placeOfBirth)}&quot;
                </button>
              ) : null}
            </div>
          ) : null}
        </label>

        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Contact Number</FormFieldLabel>
          <input
            id="kk-profile-contactNumber"
            name="contactNumber"
            value={form.contactNumber}
            onChange={(e) => setField("contactNumber", keepContactNumberDigits(e.target.value))}
            onBlur={() => handleFieldBlur("contactNumber")}
            inputMode="numeric"
            required
            {...getFieldErrorAttributes("contactNumber")}
            className={getFieldControlClass("contactNumber", "w-full rounded-lg border px-3 py-2")}
          />
          {renderFieldError("contactNumber")}
        </label>
      </div>

      <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Email Address</FormFieldLabel>
          <input
            id="kk-profile-email"
            name="email"
            ref={emailInputRef}
            type="email"
            value={form.email}
            readOnly
            onBlur={() => handleFieldBlur("email")}
            required
            aria-readonly="true"
            aria-invalid={Boolean(emailError || fieldErrors.email)}
            aria-describedby={[
              fieldErrors.email ? "kk-profile-email-error" : null,
              emailError ? "kk-profiling-email-error" : null,
            ].filter(Boolean).join(" ") || undefined}
            data-error={emailError || fieldErrors.email ? "true" : undefined}
            className={getFieldControlClass("email", `w-full rounded-lg border bg-slate-100 px-3 py-2 ${emailError ? "border-red-500 focus-visible:ring-red-500" : ""}`)}
          />
          {renderFieldError("email")}
          {emailError ? (
            <p id="kk-profiling-email-error" className="text-xs font-medium text-red-600 mt-1.5" role="alert">
              {emailError}
            </p>
          ) : null}
        </label>

        <label className="flex w-full flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Facebook Account (Name)</FormFieldLabel>
          <input id="kk-profile-facebook" name="facebook" value={form.facebook} onChange={(e) => setField("facebook", e.target.value)} onBlur={() => handleFieldBlur("facebook")} required {...getFieldErrorAttributes("facebook")} className={getFieldControlClass("facebook", "w-full rounded-lg border px-3 py-2")} />
          {renderFieldError("facebook")}
        </label>
      </div>

        </div>

        <div className="flex flex-col gap-5">
          <div>
            <h3 className="border-b border-slate-200 pb-2 text-lg font-bold text-slate-900">PART II: Demographic Characteristics</h3>
          </div>

      <label className="flex flex-col gap-1.5">
        <FormFieldLabel required className="text-sm font-semibold">Civil Status</FormFieldLabel>
        <SelectWithChevron id="kk-profile-civilStatus" name="civilStatus" value={form.civilStatus} onChange={(e) => setField("civilStatus", e.target.value)} onBlur={() => handleFieldBlur("civilStatus")} required {...getFieldErrorAttributes("civilStatus")} className={getFieldControlClass("civilStatus", "rounded-lg border pl-3 pr-10 py-2")}>
          <option value="">Select</option>
          <option>Single</option>
          <option>Married</option>
          <option>Widowed</option>
          <option>Annulled</option>
          <option>Divorced</option>
        </SelectWithChevron>
        {renderFieldError("civilStatus")}
      </label>

      <label className="flex flex-col gap-1.5">
        <FormFieldLabel required className="text-sm font-semibold">Youth Classification</FormFieldLabel>
        <SelectWithChevron id="kk-profile-youthClassification" name="youthClassification" value={form.youthClassification} onChange={(e) => setField("youthClassification", e.target.value)} onBlur={() => handleFieldBlur("youthClassification")} required {...getFieldErrorAttributes("youthClassification")} className={getFieldControlClass("youthClassification", "rounded-lg border pl-3 pr-10 py-2")}>
          <option value="">Select</option>
          <option>In school Youth</option>
          <option>Out of School Youth</option>
          <option>Working Youth</option>
          <option>Person w/ Disability</option>
          <option>Indigenous People</option>
        </SelectWithChevron>
        {renderFieldError("youthClassification")}
      </label>

      <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Youth age Group</FormFieldLabel>
          <SelectWithChevron id="kk-profile-youthAgeGroup" name="youthAgeGroup" value={form.youthAgeGroup} onChange={(e) => setField("youthAgeGroup", e.target.value)} onBlur={() => handleFieldBlur("youthAgeGroup")} required {...getFieldErrorAttributes("youthAgeGroup")} className={getFieldControlClass("youthAgeGroup", "rounded-lg border pl-3 pr-10 py-2")}>
            <option value="">Select</option>
            <option>Child Youth (15-17 yrs old)</option>
            <option>Core Youth (18-24 yrs old)</option>
            <option>Young Adult (15-30 yrs old)</option>
          </SelectWithChevron>
          {renderFieldError("youthAgeGroup")}
        </label>

        <label className="flex flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Work Status</FormFieldLabel>
          <SelectWithChevron id="kk-profile-workStatus" name="workStatus" value={form.workStatus} onChange={(e) => setField("workStatus", e.target.value)} onBlur={() => handleFieldBlur("workStatus")} required {...getFieldErrorAttributes("workStatus")} className={getFieldControlClass("workStatus", "rounded-lg border pl-3 pr-10 py-2")}>
            <option value="">Select</option>
            <option>Employed</option>
            <option>Unemployed</option>
            <option>Self-Employed</option>
            <option>Currently looking for a Job</option>
            <option>Not Interested Looking for a Job</option>
          </SelectWithChevron>
          {renderFieldError("workStatus")}
        </label>
      </div>

      <label className="flex flex-col gap-1.5">
        <FormFieldLabel required className="text-sm font-semibold">Educational Background</FormFieldLabel>
        <SelectWithChevron id="kk-profile-educationalBackground" name="educationalBackground" value={form.educationalBackground} onChange={(e) => setField("educationalBackground", e.target.value)} onBlur={() => handleFieldBlur("educationalBackground")} required {...getFieldErrorAttributes("educationalBackground")} className={getFieldControlClass("educationalBackground", "rounded-lg border pl-3 pr-10 py-2")}>
          <option value="">Select</option>
          <option>High school Level</option>
          <option>High school Graduate</option>
          <option>College Level</option>
        </SelectWithChevron>
        {renderFieldError("educationalBackground")}
      </label>

      <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Registered SK Voter?</FormFieldLabel>
          <SelectWithChevron id="kk-profile-registeredSKVoter" name="registeredSKVoter" value={form.registeredSKVoter} onChange={(e) => setField("registeredSKVoter", e.target.value)} onBlur={() => handleFieldBlur("registeredSKVoter")} required {...getFieldErrorAttributes("registeredSKVoter")} className={getFieldControlClass("registeredSKVoter", "rounded-lg border pl-3 pr-10 py-2")}>
            <option value="">Select</option>
            <option>Yes</option>
            <option>No</option>
          </SelectWithChevron>
          {renderFieldError("registeredSKVoter")}
        </label>

        <label className="flex flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Did you vote last SK election?</FormFieldLabel>
          <SelectWithChevron id="kk-profile-votedLastSK" name="votedLastSK" value={form.votedLastSK} onChange={(e) => setField("votedLastSK", e.target.value)} onBlur={() => handleFieldBlur("votedLastSK")} required {...getFieldErrorAttributes("votedLastSK")} className={getFieldControlClass("votedLastSK", "rounded-lg border pl-3 pr-10 py-2")}>
            <option value="">Select</option>
            <option>Yes</option>
            <option>No</option>
          </SelectWithChevron>
          {renderFieldError("votedLastSK")}
        </label>

        <label className="flex flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">Registered National Voter?</FormFieldLabel>
          <SelectWithChevron id="kk-profile-registeredNationalVoter" name="registeredNationalVoter" value={form.registeredNationalVoter} onChange={(e) => setField("registeredNationalVoter", e.target.value)} onBlur={() => handleFieldBlur("registeredNationalVoter")} required {...getFieldErrorAttributes("registeredNationalVoter")} className={getFieldControlClass("registeredNationalVoter", "rounded-lg border pl-3 pr-10 py-2")}>
            <option value="">Select</option>
            <option>Yes</option>
            <option>No</option>
          </SelectWithChevron>
          {renderFieldError("registeredNationalVoter")}
        </label>
      </div>

      <label className="flex flex-col gap-1.5">
        <FormFieldLabel required className="text-sm font-semibold">Have you already attended a KK Assembly?</FormFieldLabel>
        <SelectWithChevron id="kk-profile-attendedKKAssembly" name="attendedKKAssembly" value={form.attendedKKAssembly} onChange={(e) => setField("attendedKKAssembly", e.target.value)} onBlur={() => handleFieldBlur("attendedKKAssembly")} required {...getFieldErrorAttributes("attendedKKAssembly")} className={getFieldControlClass("attendedKKAssembly", "rounded-lg border pl-3 pr-10 py-2")}>
          <option value="">Select</option>
          <option>Yes</option>
          <option>No</option>
        </SelectWithChevron>
        {renderFieldError("attendedKKAssembly")}
      </label>

      {form.attendedKKAssembly === "Yes" && (
        <label className="flex flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">If Yes, How many times</FormFieldLabel>
          <SelectWithChevron id="kk-profile-assemblyTimes" name="assemblyTimes" value={form.assemblyTimes} onChange={(e) => setField("assemblyTimes", e.target.value)} onBlur={() => handleFieldBlur("assemblyTimes")} required {...getFieldErrorAttributes("assemblyTimes")} className={getFieldControlClass("assemblyTimes", "rounded-lg border pl-3 pr-10 py-2")}>
            <option value="">Select</option>
            <option>1-2 Times</option>
            <option>3-4 Times</option>
            <option>5 and above</option>
          </SelectWithChevron>
          {renderFieldError("assemblyTimes")}
        </label>
      )}

      {form.attendedKKAssembly === "No" && (
        <label className="flex flex-col gap-1.5">
          <FormFieldLabel required className="text-sm font-semibold">If No, Why?</FormFieldLabel>
          <SelectWithChevron id="kk-profile-noAssemblyReason" name="noAssemblyReason" value={form.noAssemblyReason} onChange={(e) => setField("noAssemblyReason", e.target.value)} onBlur={() => handleFieldBlur("noAssemblyReason")} required {...getFieldErrorAttributes("noAssemblyReason")} className={getFieldControlClass("noAssemblyReason", "rounded-lg border pl-3 pr-10 py-2")}>
            <option value="">Select</option>
            <option>There were no KK Assembly Meetings</option>
            <option>Not interested to attend</option>
          </SelectWithChevron>
          {renderFieldError("noAssemblyReason")}
        </label>
      )}

        </div>

        <div className="flex flex-col gap-5">
          <div>
            <h3 className="border-b border-slate-200 pb-2 text-lg font-bold text-slate-900">
              PART III: Documents
            </h3>
            <p className="mt-2 text-sm text-slate-500">
              Upload all four required foundational documents. Each file must be no larger than 10 MB.
            </p>
            <p className="mt-3 flex items-center gap-2 rounded-lg border border-sky-100 bg-sky-50/80 px-3 py-2 text-xs leading-snug text-slate-700">
              <MapPin className="h-4 w-4 shrink-0 text-cyan-700" aria-hidden="true" />
              <span>
                Bring the original documents to the barangay for in-person verification.
              </span>
            </p>
          </div>

          <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
            <DocumentUploadCard
              cardId="kk-document-photo"
              title="Profile Picture (2x2)"
              required
              acceptedFormats="JPG/JFIF, PNG, WebP"
              accept="image/jpeg,image/jfif,.jfif,image/png,image/webp"
              maxSize={10 * 1024 * 1024}
              ocrStrategy="none"
              initialFile={idFiles.photo ?? null}
              onUpload={(file) => handleIdFileChange("photo", file)}
              onVerificationStateChange={(state) => updateDocumentVerificationState("photo", state)}
            />
            <DocumentUploadCard
              cardId="kk-document-birthCertificate"
              title="Birth Certificate"
              required
              acceptedFormats="PDF, JPG/JFIF, PNG, WebP"
              accept="application/pdf,image/jpeg,image/jfif,.jfif,image/png,image/webp"
              maxSize={10 * 1024 * 1024}
              ocrStrategy="birth-certificate"
              helperText="Used to legally verify the 15-30 age requirement."
              initialFile={idFiles.birthCertificate ?? null}
              attemptCount={attemptsBySlot.birthCertificate}
              firstName={form.firstName}
              middleInitial={form.middleInitial}
              lastName={form.lastName}
              onUpload={(file) => handleIdFileChange("birthCertificate", file)}
              onVerificationStateChange={(state) => updateDocumentVerificationState("birthCertificate", state)}
              onFailedOcrAttempt={(reason) =>
                recordFailedOcrAttempt("birthCertificate", reason)
              }
            />
            <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-3">
              <div className="mb-2">
                <h4 className="text-sm font-semibold text-slate-900">
                  <FormFieldLabel required>Valid ID (Front and Back)</FormFieldLabel>
                </h4>
                <p className="mt-1 text-[11px] leading-snug text-slate-500">
                  Upload both sides of one valid ID.
                </p>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <DocumentUploadCard
                  cardId="kk-document-front"
                  title="Front"
                  required
                  acceptedFormats="JPG/JFIF, PNG, WebP"
                  accept="image/jpeg,image/jfif,.jfif,image/png,image/webp"
                  maxSize={10 * 1024 * 1024}
                  ocrStrategy="validIdFront"
                  compact
                  initialFile={idFiles.front ?? null}
                  attemptCount={attemptsBySlot.validIdFront}
                  firstName={form.firstName}
                  middleInitial={form.middleInitial}
                  lastName={form.lastName}
                  verificationError={frontVerificationError}
                  onUpload={(file) => handleIdFileChange("front", file)}
                  onOcrStateChange={(state) => updateOcrDocumentState("front", state)}
                  onVerificationStateChange={(state) => updateDocumentVerificationState("front", state)}
                  onFailedOcrAttempt={(reason) =>
                    recordFailedOcrAttempt("validIdFront", reason)
                  }
                />
                <DocumentUploadCard
                  cardId="kk-document-back"
                  title="Back"
                  required
                  acceptedFormats="JPG/JFIF, PNG, WebP"
                  accept="image/jpeg,image/jfif,.jfif,image/png,image/webp"
                  maxSize={10 * 1024 * 1024}
                  ocrStrategy="validIdBack"
                  compact
                  initialFile={idFiles.back ?? null}
                  attemptCount={attemptsBySlot.validIdBack}
                  firstName={form.firstName}
                  middleInitial={form.middleInitial}
                  lastName={form.lastName}
                  onUpload={(file) => handleIdFileChange("back", file)}
                  onOcrStateChange={(state) => updateOcrDocumentState("back", state)}
                  onVerificationStateChange={(state) => updateDocumentVerificationState("back", state)}
                  onFailedOcrAttempt={(reason) =>
                    recordFailedOcrAttempt("validIdBack", reason)
                  }
                />
              </div>
              {idHashCheckStatus === "checking" ? (
                <p className="mt-2 text-xs text-slate-500" role="status">
                  Verifying document uniqueness...
                </p>
              ) : null}
            </div>
            <DocumentUploadCard
              cardId="kk-document-residency"
              title="Certificate of Residency"
              required
              acceptedFormats="PDF, JPG/JFIF, PNG, WebP"
              accept="application/pdf,image/jpeg,image/jfif,.jfif,image/png,image/webp"
              maxSize={10 * 1024 * 1024}
              ocrStrategy="residency"
              helperText="Must prove at least 6 months of residency for KK, or 1 year if you plan to apply for SKEAP."
              initialFile={idFiles.residency ?? null}
              attemptCount={attemptsBySlot.certificateOfResidency}
              firstName={form.firstName}
              middleInitial={form.middleInitial}
              lastName={form.lastName}
              onUpload={(file) => handleIdFileChange("residency", file)}
              onOcrStateChange={(state) => updateOcrDocumentState("residency", state)}
              onVerificationStateChange={(state) => updateDocumentVerificationState("residency", state)}
              onFailedOcrAttempt={(reason) =>
                recordFailedOcrAttempt("certificateOfResidency", reason)
              }
            />
          </div>

        </div>
      </div>

      {showConsentModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40">
          <div className="min-h-screen flex items-center justify-center px-4 py-10">
            <div role="dialog" aria-modal="true" className="relative z-10 max-w-3xl w-full rounded-lg bg-white p-6 shadow-xl">
              <div className="flex items-start justify-between">
                <h4 className="text-lg font-semibold">Informed Consent — KK Profiling</h4>
                <button type="button" onClick={() => setShowConsentModal(false)} className="text-sm text-slate-500 hover:text-slate-900">Close</button>
              </div>
              <div className="mt-4 max-h-[70vh] overflow-y-auto text-sm text-slate-700 space-y-3">
                <p><strong>Katipunan ng Kabataan (KK) Profiling</strong></p>
                <p><strong>Consulting Agency:</strong> National Youth Commission (NYC), Quezon City, Philippines</p>
                <p><strong>1. Purpose and Use of Your Information</strong><br/>KK Profiling collects information for official youth program administration. Your registered KK profile details—including identity and birth details—are securely stored in the Barangay Pico Youth Registry and may be used to auto-fill official Sangguniang Kabataan program applications, such as SKEAP. Access and use are limited to authorized Barangay Pico personnel for these official purposes, consistent with the Data Privacy Act of 2012 (RA 10173).</p>
                <p><strong>2. Terms and Duration of Participation</strong><br/>You are asked to join the study as participant in the KK Profiling. The conduct of the profiling will take 2 to 3 hours per Barangay; the data will serve as an updated National database of the Katipunan ng Kabataan members in the Philippines.</p>
                <p><strong>3. Risks/Confidentiality</strong><br/>Your participation in the study will be treated with utmost confidentiality. Any information collected from you will be used in the Database management. Also, your safety is also my primary concern. The profiling ensures that there will be no risk to encounter during the process of data collection.</p>
                <p><strong>4. Compensation</strong><br/>The activity is mandated by the Department of Interior and Local Government together with the National Youth Commission; there will be no monetary remuneration other than our sincerest gratitude for your time and effort. Your participation will be highly appreciated.</p>
                <p><strong>5. Inquiries</strong><br/>If you have any question/s on the administration of the survey question or the study in general, please do not hesitate to contact the research proponent through the following information: FB Account: SK Barangay Pico — Email Address: skbarangaypico@gmail.com</p>
                <p>By clicking &quot;Submit&quot; on the registration form you acknowledge that you have read and understood the information provided in this consent form and agree to participate in Barangay Pico&apos;s KK Profiling, including the use of your data as part of a corpus.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {accountExistsFallback && (
        <div
          ref={accountExistsRef}
          tabIndex={-1}
          className="mb-4 rounded-2xl border border-teal-200 bg-teal-50 p-4 text-slate-900 shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
        >
          <div className="flex items-center gap-2 text-teal-900 font-semibold text-sm">
            <svg className="h-5 w-5 text-teal-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            Welcome back! An account is already tied to this email.
          </div>
          <p className="mt-2 text-xs text-teal-700">
            It looks like you started your KK Profiling earlier. To protect your data and continue your SKEAP application smoothly, please verify your identity.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => router.push(`/login?next=${encodeURIComponent(successRedirectTo)}`)}
              className="inline-flex justify-center rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700 transition"
            >
              Sign In to Continue
            </button>
            <button
              type="button"
              onClick={() => handleTriggerMagicLink(form.email)}
              className="inline-flex justify-center rounded-lg border border-teal-600 bg-white px-3 py-2 text-xs font-semibold text-teal-600 hover:bg-teal-50 transition"
            >
              Send One-Time Access Link
            </button>
          </div>
          {magicLinkSent && (
            <p className="mt-3 text-xs text-teal-700">A one-time access link has been sent to your email.</p>
          )}
        </div>
      )}
      <div className="mt-4 border-t border-slate-200 pt-6">
        {manualReviewAvailable ? (
          <div
            role="status"
            aria-live="polite"
            className="mb-4 flex items-center gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-800"
          >
            <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Having trouble verifying a document? You can still submit your application—an SK Admin will review your uploaded files directly.
            </p>
          </div>
        ) : null}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="flex flex-1 flex-col gap-1.5">
            <div className="flex items-start gap-3">
              <input
                id="kk-profile-consent"
                name="consent"
                type="checkbox"
                required
                aria-required="true"
                checked={form.consent}
                onChange={(e) => setField("consent", e.target.checked)}
                onBlur={() => handleFieldBlur("consent")}
                {...getFieldErrorAttributes("consent")}
                className={`mt-1 shrink-0 ${fieldErrors.consent ? "border-red-500 focus-visible:ring-red-500" : ""}`}
              />
              <div className="text-sm">
                <FormFieldLabel htmlFor="kk-profile-consent" required className="cursor-pointer">
                  I have read and understood the informed consent and agree to participate in Barangay Pico&apos;s KK Profiling.
                </FormFieldLabel>
                <button
                  type="button"
                  onClick={() => setShowConsentModal(true)}
                  className="ml-2 inline-flex cursor-pointer items-center rounded-sm text-sm font-medium text-slate-700 underline decoration-slate-400 underline-offset-2 transition-colors hover:text-[#0F3D5C] hover:decoration-[#0F3D5C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D5C] focus-visible:ring-offset-2"
                >
                  (Read consent)
                </button>
              </div>
            </div>
            {renderFieldError("consent")}
          </div>
          <button
            type="submit"
            disabled={
              submitting ||
              isDocumentScanning ||
              (!hasDocumentError && (
                Boolean(emailError) ||
                idHashCheckStatus === "checking" ||
                idHashCheckStatus === "duplicate" ||
                idHashCheckStatus === "error" ||
                (!areDocumentsReady && !manualReviewAvailable)
              ))
            }
            className="inline-flex h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-xl bg-slate-800 px-6 text-sm font-semibold text-white shadow-sm transition-all hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-800 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting
              ? "Submitting..."
              : manualReviewAvailable && !isDocumentScanning
                ? "Submit Anyway"
                : "Submit"}
          </button>
        </div>
      </div>
          </fieldset>
      </form>

      <KkProfilingSuccessInterstitial
        open={showSuccessModal}
      />
        </>
      )}
    </>
  );
}
