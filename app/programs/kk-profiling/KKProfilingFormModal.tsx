"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent } from "react";
import { Eye, FileText, LoaderCircle, Upload, X } from "lucide-react";
import { useRouter } from "next/navigation";
import FloatingFeedback from "@/app/components/FloatingFeedback";
import { OFFICIAL_SITIOS } from "@/lib/kk";
import {
  isValidContactNumber,
  isValidNameInput,
  keepContactNumberDigits,
  removeNameNumbers,
} from "@/lib/kk-profiling-inputs";
import { scanDocument } from "@/lib/ocrValidation";
import { compressImageForUpload } from "@/lib/image-compression";
import FormFieldLabel from "@/app/components/FormFieldLabel";
import {
  getPlaceOfBirthSuggestion,
  validatePlaceOfBirth,
} from "@/lib/place-of-birth-schema";

type KKProfilingRegistrationData = {
  id: string;
  fullName: string;
  address: string;
  sex: string;
  age: number;
  birthDate: string;
  placeOfBirth?: string | null;
  email: string;
  facebook: string;
  contactNumber: string;
  civilStatus: string;
  youthClassification: string;
  youthAgeGroup: string;
  workStatus: string;
  educationalBackground: string;
  registeredSKVoter: string;
  votedLastSK: string;
  registeredNationalVoter: string;
  attendedKKAssembly: string;
  assemblyTimes?: string | null;
  noAssemblyReason?: string | null;
  idDocumentType?: string | null;
  idFrontFileUrl?: string | null;
  idBackFileUrl?: string | null;
  idSingleFileUrl?: string | null;
  photoFileUrl?: string | null;
  birthCertificateFileUrl?: string | null;
  residencyStatementAcknowledgement?: boolean;
  reviewStatus: string;
  submittedAt?: string | null;
};

type SelectedFiles = {
  photo?: File | null;
  birthCertificate?: File | null;
  front?: File | null;
  back?: File | null;
  single?: File | null;
};

type Props = {
  isOpen: boolean;
  registration: KKProfilingRegistrationData;
  onClose: () => void;
  onSaved: (updated: KKProfilingRegistrationData) => void;
};

type UnifiedDocumentDropzoneProps = {
  title: string;
  documentType?: "front_id" | "back_id" | "certificate";
  existingUrl?: string | null;
  selectedFile?: File | null;
  frontFile?: File | null;
  accept: string;
  helper: string;
  heightClassName?: string;
  statusMessage?: string | null;
  statusMessageRole?: "alert" | "status";
  firstName?: string;
  lastName?: string;
  middleInitial?: string;
  profileBirthDate?: string;
  profileAddress?: string;
  onFileChange: (file: File | null) => void;
};

type DocumentValidationStatus = "idle" | "scanning" | "success" | "needs_review" | "error";

function resolveDocumentPreviewUrl(value?: string | null) {
  const storedValue = value?.trim();
  if (!storedValue) return null;
  if (/^https?:\/\//i.test(storedValue)) return storedValue;

  const cleanPath = storedValue.split(/[?#]/, 1)[0].replace(/^\/+/, "");
  const segments = cleanPath.split("/").filter(Boolean);
  const isPrivateDocumentUrl =
    segments[0] === "api" && segments[1] === "private-documents";
  const isPrivateDocumentPath = [
    "kk-verification",
    "skeap-applications",
    "grantee-clearances",
  ].includes(segments[0]);
  const pathSegments = isPrivateDocumentUrl ? segments.slice(2) : segments;

  if (!isPrivateDocumentUrl && !isPrivateDocumentPath) {
    return storedValue.startsWith("/api/") ? storedValue : null;
  }
  if (pathSegments.length < 3) return null;

  try {
    const decodedSegments = pathSegments.map((segment) => decodeURIComponent(segment));
    if (decodedSegments.some((segment) => !segment || segment === "." || segment === ".." || /[\\/]/.test(segment))) {
      return null;
    }
    return `/api/private-documents/${decodedSegments.map(encodeURIComponent).join("/")}`;
  } catch {
    return null;
  }
}

function UnifiedDocumentDropzone({
  title,
  documentType,
  existingUrl,
  selectedFile,
  frontFile,
  accept,
  helper,
  heightClassName = "h-full min-h-[12rem]",
  statusMessage,
  statusMessageRole = "status",
  firstName,
  lastName,
  middleInitial,
  profileBirthDate,
  profileAddress,
  onFileChange,
}: UnifiedDocumentDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [validationStatus, setValidationStatus] = useState<DocumentValidationStatus>("idle");
  const [validationMessage, setValidationMessage] = useState<string | null>(null);
  const [isPickingFile, setIsPickingFile] = useState(false);
  const scanAttemptRef = useRef(0);
  const hasExistingFile = Boolean(existingUrl);
  const hasSelectedFile = Boolean(selectedFile);
  const selectedFileUrl = useMemo(() => {
    return selectedFile ? URL.createObjectURL(selectedFile) : null;
  }, [selectedFile]);
  const resolvedExistingUrl = resolveDocumentPreviewUrl(existingUrl);
  const previewUrl = selectedFileUrl ?? resolvedExistingUrl;
  const [failedPreviewUrl, setFailedPreviewUrl] = useState<string | null>(null);
  const cleanUrl = (resolvedExistingUrl ?? "").split("?")[0].toLowerCase();
  const isPdf = selectedFile
    ? selectedFile.type.toLowerCase() === "application/pdf" ||
      selectedFile.name.toLowerCase().endsWith(".pdf")
    : cleanUrl.endsWith(".pdf");
  const isDocumentFallback = isPdf || Boolean(previewUrl && failedPreviewUrl === previewUrl);

  useEffect(() => {
    return () => {
      if (selectedFileUrl) {
        URL.revokeObjectURL(selectedFileUrl);
      }
    };
  }, [selectedFileUrl]);

  const openFilePicker = () => {
    const input = inputRef.current;
    if (!input || isPickingFile) return;

    input.value = "";
    setIsPickingFile(true);
    window.addEventListener(
      "focus",
      () => window.setTimeout(() => setIsPickingFile(false), 100),
      { once: true },
    );
    input.click();
  };

  const scanSelectedFile = async (file: File | null) => {
    const scanAttempt = ++scanAttemptRef.current;
    const fileType = file?.type.toLowerCase() ?? "";
    const isJfif = Boolean(file && /\.jfif$/i.test(file.name)) &&
      (!fileType || fileType === "application/octet-stream" || fileType === "image/jfif" || fileType === "image/jpeg");
    const acceptedTypes = accept.split(",").map((type) => type.trim().toLowerCase());
    const isAccepted = acceptedTypes.some((type) =>
      type.startsWith(".")
        ? Boolean(file && file.name.toLowerCase().endsWith(type))
        : fileType === type,
    );
    if (file && !isAccepted && !isJfif) {
      if (inputRef.current) inputRef.current.value = "";
      setValidationStatus("error");
      setValidationMessage("Unsupported file format.");
      return;
    }
    if (file && (file.size === 0 || file.size > 10 * 1024 * 1024)) {
      if (inputRef.current) inputRef.current.value = "";
      setValidationStatus("error");
      setValidationMessage("File must be 10 MB or smaller.");
      return;
    }

    onFileChange(file);
    setValidationMessage(null);

    if (!file) {
      setValidationStatus("idle");
      return;
    }

    if (!documentType) {
      setValidationStatus("success");
      return;
    }

    if (
      (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) &&
      documentType === "certificate"
    ) {
      setValidationStatus("needs_review");
      setValidationMessage("PDF selected; document review is required.");
      return;
    }

    setValidationStatus("scanning");

    try {
      const result = await scanDocument(file, documentType, {
        firstName: documentType === "front_id" || documentType === "certificate" || documentType === "back_id" ? firstName : undefined,
        lastName: documentType === "front_id" || documentType === "certificate" || documentType === "back_id" ? lastName : undefined,
        middleInitial: documentType === "front_id" ? middleInitial : undefined,
        profileBirthDate: documentType === "back_id" ? profileBirthDate : undefined,
        profileAddress: documentType === "back_id" ? profileAddress : undefined,
        frontImageFile: documentType === "back_id" ? frontFile : undefined,
      });

      if (scanAttempt !== scanAttemptRef.current) return;
      setValidationStatus(
        result.status === "needs_review"
          ? "needs_review"
          : result.status === "success" && result.isValid
            ? "success"
            : "error",
      );
      setValidationMessage(result.message || result.badgeText || null);
    } catch (error) {
      if (scanAttempt !== scanAttemptRef.current) return;
      setValidationStatus("error");
      setValidationMessage(error instanceof Error ? error.message : "Unable to scan this document.");
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    void scanSelectedFile(event.dataTransfer.files?.[0] ?? null);
  };

  const handleUndo = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (inputRef.current) inputRef.current.value = "";
    void scanSelectedFile(null);
  };

  const badgeLabel = validationStatus === "error"
    ? "Invalid Document"
    : hasSelectedFile
      ? "New File"
      : hasExistingFile
        ? "On File"
        : "Required";
  const badgeClassName = validationStatus === "error"
    ? "border border-rose-200 bg-rose-50 text-rose-700"
    : hasSelectedFile
      ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
      : hasExistingFile
        ? "border border-sky-200 bg-sky-50 text-sky-800"
        : "border border-slate-200 bg-slate-100 text-slate-700";
  const caption = validationStatus === "error" && validationMessage
    ? validationMessage
    : validationStatus === "scanning"
      ? "Scanning document with OCR..."
      : validationStatus === "needs_review" && validationMessage
        ? validationMessage
        : statusMessage;
  const captionRole = validationStatus === "error" && validationMessage
    ? "alert"
    : validationStatus === "scanning" || validationStatus === "needs_review"
      ? "status"
      : statusMessageRole;
  const displayCaption = caption
    ?? (previewUrl && failedPreviewUrl === previewUrl
      ? "Preview unavailable"
      : !previewUrl
        ? hasExistingFile
          ? "Preview unavailable"
          : helper
        : null);

  return (
    <div
      aria-busy={isPickingFile}
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
      className={`group relative flex ${heightClassName} flex-col items-center justify-center overflow-hidden rounded-xl border border-slate-200 px-3 py-4 text-center ${
        isDocumentFallback ? "bg-slate-800" : "bg-slate-700"
      }`}
    >
      {previewUrl && !isPdf && failedPreviewUrl !== previewUrl ? (
        <img
          src={previewUrl}
          alt={`${title} preview`}
          className={`absolute inset-0 h-full w-full bg-slate-800 ${
            title === "2x2 ID Picture" ? "object-contain" : "object-cover"
          }`}
          onError={() => setFailedPreviewUrl(previewUrl)}
        />
      ) : null}
      {!isDocumentFallback ? (
        <div className={`absolute inset-0 ${validationStatus === "error" ? "bg-slate-900/72" : "bg-slate-900/55"}`} />
      ) : null}

      {previewUrl ? (
        <a
          href={previewUrl}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={`View ${title} in a new tab`}
          onClick={(event) => event.stopPropagation()}
          className="absolute right-3 top-3 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-black/35 text-white shadow-sm transition-colors hover:bg-black/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <Eye className="h-4 w-4" aria-hidden="true" />
        </a>
      ) : null}

      <div className="relative z-[1] flex w-full flex-col items-center">
        <p className="flex items-center justify-center gap-1 font-semibold text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]">
          {isDocumentFallback ? <FileText className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
          {title} <span className="text-rose-300">*</span>
        </p>
        <span className={`mt-1.5 inline-flex max-w-full items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${badgeClassName}`}>
          {badgeLabel}
        </span>
        {selectedFile ? (
          <p
            className="mt-1 max-w-[85%] truncate text-[11px] text-slate-100"
            title={selectedFile.name}
          >
            {selectedFile.name}
          </p>
        ) : null}

        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              openFilePicker();
            }}
            disabled={isPickingFile}
            aria-busy={isPickingFile}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3.5 py-1.5 text-xs font-medium text-slate-900 shadow-sm transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-slate-800 disabled:cursor-wait disabled:opacity-70"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Replace file
          </button>
          {hasSelectedFile ? (
            <button
              type="button"
              onClick={handleUndo}
              className="text-xs font-medium text-white underline decoration-white/60 underline-offset-2 [text-shadow:0_1px_3px_rgba(0,0,0,0.85)] hover:text-white/80"
            >
              Undo
            </button>
          ) : null}
        </div>

        {displayCaption ? (
          <p
            className={`mt-2 line-clamp-1 text-xs text-slate-100 ${
              validationStatus === "error"
                ? "font-medium [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]"
                : ""
            }`}
            role={captionRole}
          >
            {validationStatus === "scanning" ? (
              <LoaderCircle className="mr-1 inline h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            {displayCaption}
          </p>
        ) : null}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        aria-label={`Replace ${title}`}
        aria-required={!hasExistingFile}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          setIsPickingFile(false);
          const file = event.currentTarget.files?.item(0) ?? null;
          event.currentTarget.value = "";
          if (file) void scanSelectedFile(file);
        }}
        className="hidden"
      />
    </div>
  );
}

function computeAgeFromBirthDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) {
    return "";
  }

  const birthDate = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(birthDate.getTime())) {
    return "";
  }

  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth();
  const currentDay = now.getUTCDate();

  let age = currentYear - birthDate.getUTCFullYear();
  if (currentMonth < birthDate.getUTCMonth() || (currentMonth === birthDate.getUTCMonth() && currentDay < birthDate.getUTCDate())) {
    age -= 1;
  }

  return age >= 0 ? String(age) : "";
}

function splitEditName(fullName: string) {
  const parts = fullName.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  return {
    firstName: parts[0] ?? "",
    lastName: parts.length > 1 ? parts[parts.length - 1] : "",
    middleName: parts.length > 2 ? parts.slice(1, -1).join(" ") : "",
  };
}

function splitEditAddress(address: string) {
  const parts = address.split(",").map((part) => part.trim()).filter(Boolean);
  const sitioIndex = parts.findIndex((part) => OFFICIAL_SITIOS.some((sitio) => sitio.toLowerCase() === part.toLowerCase()));
  return {
    sitio: sitioIndex >= 0 ? parts[sitioIndex] : parts[0] ?? "",
    barangay: parts.find((part) => /pico/i.test(part)) ?? "Pico",
    municipality: parts.find((part) => /la trinidad/i.test(part)) ?? "La Trinidad",
    province: parts.find((part) => /benguet/i.test(part)) ?? "Benguet",
  };
}

function getEditFormValues(registration: KKProfilingRegistrationData) {
  const name = splitEditName(registration.fullName ?? "");
  const address = splitEditAddress(registration.address ?? "");
  return {
    ...name,
    ...address,
    sex: registration.sex ?? "",
    age: registration.age ? String(registration.age) : "",
    birthDate: registration.birthDate ? registration.birthDate.slice(0, 10) : "",
    placeOfBirth: registration.placeOfBirth ?? "",
    email: registration.email ?? "",
    facebook: registration.facebook ?? "",
    contactNumber: keepContactNumberDigits(registration.contactNumber ?? ""),
    civilStatus: registration.civilStatus ?? "",
    youthClassification: registration.youthClassification ?? "",
    youthAgeGroup: registration.youthAgeGroup ?? "",
    workStatus: registration.workStatus ?? "",
    educationalBackground: registration.educationalBackground ?? "",
    registeredSKVoter: registration.registeredSKVoter ?? "",
    votedLastSK: registration.votedLastSK ?? "",
    registeredNationalVoter: registration.registeredNationalVoter ?? "",
    attendedKKAssembly: registration.attendedKKAssembly ?? "",
    assemblyTimes: registration.assemblyTimes ?? "",
    noAssemblyReason: registration.noAssemblyReason ?? "",
  };
}

export default function KKProfilingFormModal({ isOpen, registration, onClose, onSaved }: Props) {
  const router = useRouter();
  const placeOfBirthInputRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState(() => getEditFormValues(registration));
  const [selectedFiles, setSelectedFiles] = useState<SelectedFiles>({
    photo: null,
    birthCertificate: null,
    front: null,
    back: null,
    single: null,
  });
  const selectedFilesRef = useRef<SelectedFiles>({
    photo: null,
    birthCertificate: null,
    front: null,
    back: null,
    single: null,
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [validationMessage, setValidationMessage] = useState<string | null>(null);
  const [idHashCheckStatus, setIdHashCheckStatus] = useState<
    "idle" | "checking" | "verified" | "duplicate" | "error" | "unavailable"
  >("idle");
  const [idHashCheckError, setIdHashCheckError] = useState<string | null>(null);
  const idHashCheckGenerationRef = useRef(0);
  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: "success" | "error" | "warning"; message: string } | null>(null);

  useEffect(() => {
    setForm(getEditFormValues(registration));
    const emptyFiles = { photo: null, birthCertificate: null, front: null, back: null, single: null };
    selectedFilesRef.current = emptyFiles;
    setSelectedFiles(emptyFiles);
    setMessage(null);
    setValidationMessage(null);
    setIdHashCheckStatus("idle");
    setIdHashCheckError(null);
    idHashCheckGenerationRef.current += 1;
    setTouchedFields({});
    setFieldErrors({});
    // Keep a selected replacement when the parent recreates this registration object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registration.id]);

  if (!isOpen) {
    return feedback ? (
      <FloatingFeedback
        message={feedback.message}
        type={feedback.type}
        onDismiss={() => setFeedback(null)}
      />
    ) : null;
  }

  function setField<Key extends keyof typeof form>(key: Key, value: typeof form[Key]) {
    setForm((current) => ({ ...current, [key]: value }));
    if (key === "placeOfBirth" && (touchedFields.placeOfBirth || fieldErrors.placeOfBirth)) {
      const error = validatePlaceOfBirth(String(value ?? ""));
      setFieldErrors((current) => {
        const next = { ...current };
        if (error) next.placeOfBirth = error;
        else delete next.placeOfBirth;
        return next;
      });
    }
  }

  function handlePlaceOfBirthBlur() {
    setTouchedFields((current) => ({ ...current, placeOfBirth: true }));
    const error = validatePlaceOfBirth(form.placeOfBirth);
    setFieldErrors((current) => {
      const next = { ...current };
      if (error) next.placeOfBirth = error;
      else delete next.placeOfBirth;
      return next;
    });
  }

  function handleBirthDateChange(value: string) {
    setForm((current) => ({
      ...current,
      birthDate: value,
      age: computeAgeFromBirthDate(value),
    }));
  }

  function handleFileChange(field: keyof SelectedFiles, file: File | null) {
    const updatedFiles = {
      ...selectedFilesRef.current,
      [field]: file,
    };
    selectedFilesRef.current = updatedFiles;
    setSelectedFiles(updatedFiles);
    if (field !== "front") return;

    const generation = ++idHashCheckGenerationRef.current;
    setIdHashCheckError(null);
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
            setIdHashCheckError(
              response.status === 401
                ? "Your session may have expired. Sign in again before continuing."
                : response.status === 404
                  ? "Your account profile could not be found. Sign out and sign in again."
                  : "Your account cannot verify this ID. Contact support.",
            );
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
          const clearedFiles = { ...selectedFilesRef.current, front: null };
          selectedFilesRef.current = clearedFiles;
          setSelectedFiles(clearedFiles);
          setIdHashCheckStatus("duplicate");
          setIdHashCheckError(
            "This ID was already used.",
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
        setIdHashCheckError(
          "We couldn't check this ID right now. It will be checked again when you submit.",
        );
      }
    })();
  }

  function validate(files: SelectedFiles) {
    if (idHashCheckStatus === "checking") {
      return "Please wait while we verify your ID document.";
    }
    if (idHashCheckStatus === "duplicate" || idHashCheckStatus === "error") {
      return idHashCheckError ?? "Please upload a different valid ID.";
    }
    if (!form.lastName.trim() || !form.firstName.trim() || !form.middleName.trim()) return "First, middle, and last name are required.";
    if (![form.firstName, form.middleName, form.lastName].every(isValidNameInput)) {
      return "First, middle, and last names must each contain at least two letters and no numbers.";
    }
    if (!form.sitio.trim() || !form.barangay.trim() || !form.municipality.trim() || !form.province.trim()) return "Complete address details are required.";
    if (!form.sex.trim()) return "Sex is required.";
    if (!form.birthDate.trim()) return "Birth date is required.";
    if (!form.email.trim()) return "Email is required.";
    if (!form.contactNumber.trim()) return "Contact number is required.";
    if (!isValidContactNumber(form.contactNumber)) return "Contact number can contain numbers only.";
    if (!form.civilStatus.trim()) return "Civil status is required.";
    if (!form.youthClassification.trim()) return "Youth classification is required.";
    if (!form.youthAgeGroup.trim()) return "Youth age group is required.";
    if (!form.workStatus.trim()) return "Work status is required.";
    if (!form.educationalBackground.trim()) return "Educational background is required.";
    if (!form.registeredSKVoter.trim()) return "Registered SK voter status is required.";
    if (!form.votedLastSK.trim()) return "SK election participation is required.";
    if (!form.registeredNationalVoter.trim()) return "National voter status is required.";
    if (!form.attendedKKAssembly.trim()) return "KK Assembly attendance is required.";
    if (form.attendedKKAssembly === "Yes" && !form.assemblyTimes?.trim()) return "Please indicate how many assemblies you attended.";
    if (form.attendedKKAssembly === "No" && !form.noAssemblyReason?.trim()) return "Please explain why you did not attend a KK Assembly.";
    if (!files.front && !registration.idFrontFileUrl) return "Please upload the front of your valid ID.";
    if (!files.back && !registration.idBackFileUrl) return "Please upload the back of your valid ID.";
    if (!files.single && !registration.idSingleFileUrl) return "Please upload your Certificate of Residency.";
    if (!files.photo && !registration.photoFileUrl) return "Please upload your 2x2 ID picture.";
    if (!files.birthCertificate && !registration.birthCertificateFileUrl) return "Please upload your Birth Certificate.";
    // Residency confirmation is captured from the uploaded document itself; no checkbox required.
    return null;
  }

  async function handleSave() {
    const currentFiles = selectedFilesRef.current;
    const initialForm = getEditFormValues(registration);
    const hasFormChanges = Object.keys(initialForm).some(
      (key) => form[key as keyof typeof form] !== initialForm[key as keyof typeof initialForm],
    );
    const hasSelectedFiles = Boolean(
      currentFiles.photo ||
      currentFiles.birthCertificate ||
      currentFiles.front ||
      currentFiles.back ||
      currentFiles.single,
    );
    const isReturned = registration.reviewStatus.trim().toLowerCase() === "returned";

    if (isReturned && !hasFormChanges && !hasSelectedFiles) {
      setFeedback({
        type: "warning",
        message: "Please edit the file(s) or detail(s) we requested you to update to proceed.",
      });
      return;
    }

    setMessage(null);
    setValidationMessage(null);
    setFeedback(null);
    setTouchedFields((current) => ({ ...current, placeOfBirth: true }));
    const placeOfBirthError = validatePlaceOfBirth(form.placeOfBirth);
    setFieldErrors((current) => {
      const next = { ...current };
      if (placeOfBirthError) next.placeOfBirth = placeOfBirthError;
      else delete next.placeOfBirth;
      return next;
    });
    if (placeOfBirthError) {
      setValidationMessage(`Place of Birth: ${placeOfBirthError}`);
      placeOfBirthInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      placeOfBirthInputRef.current?.focus();
      return;
    }
    setIsSubmitting(true);
    try {
      const files = selectedFilesRef.current;
      const validationError = validate(files);
      if (validationError) {
        setValidationMessage(validationError);
        return;
      }

      const formData = new FormData();
      const fullName = [form.firstName, form.middleName, form.lastName].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
      const address = [form.sitio, form.barangay, form.municipality, form.province].filter(Boolean).join(", ");
      formData.append("fullName", fullName);
      formData.append("address", address);
      formData.append("lastName", form.lastName);
      formData.append("firstName", form.firstName);
      formData.append("middleInitial", form.middleName);
      formData.append("sitio", form.sitio);
      formData.append("barangay", form.barangay);
      formData.append("municipality", form.municipality);
      formData.append("province", form.province);
      formData.append("sex", form.sex);
      formData.append("age", String(Number(form.age) || 0));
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
      formData.append("assemblyTimes", form.assemblyTimes ?? "");
      formData.append("noAssemblyReason", form.noAssemblyReason ?? "");
      formData.append("documentType", "Valid ID + Certificate of Residency");
      if (files.front) {
        const digest = await window.crypto.subtle.digest("SHA-256", await files.front.arrayBuffer());
        const originalIdHash = Array.from(new Uint8Array(digest), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
        formData.append("idDocumentHash", originalIdHash);
      }

      const appendSelectedFile = async (field: string, file: File | null | undefined) => {
        if (file instanceof File && file.size > 0) {
          formData.append(field, await compressImageForUpload(file));
        }
      };
      await Promise.all([
        appendSelectedFile("frontFile", files.front),
        appendSelectedFile("backFile", files.back),
        appendSelectedFile("residencyFile", files.single),
        appendSelectedFile("photoFile", files.photo),
        appendSelectedFile("birthCertificateFile", files.birthCertificate),
      ]);

      const response = await fetch("/api/programs/kk-profiling/registration-with-id", {
        method: "PUT",
        body: formData,
      });

      const responseText = await response.text();
      let body: Record<string, unknown> = {};
      if (responseText) {
        try {
          body = JSON.parse(responseText) as Record<string, unknown>;
        } catch {
          throw new Error(`The server returned an invalid response (${response.status}). Please try again.`);
        }
      }
      if (!response.ok) {
        throw new Error(
          typeof body.error === "string" ? body.error : `Unable to resubmit your application (${response.status}).`,
        );
      }

      setFeedback({ type: "success", message: "Application successfully resubmitted." });
      onSaved({
        ...registration,
        ...body,
      });
      onClose();
      router.refresh();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Unable to resubmit your application.";
      setMessage(errorMessage);
      setFeedback({ type: "error", message: errorMessage });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
      {feedback ? (
        <FloatingFeedback
          message={feedback.message}
          type={feedback.type}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}
      <div className="relative mx-auto flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-[2rem] border border-white/70 bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-6 py-5 sm:px-8">
          <div>
            <div>
              <h2 className="text-xl font-semibold text-slate-950">KK Profiling Registration</h2>
              <p className="mt-1 text-xs text-slate-500">
                Fields marked with <span className="font-semibold text-rose-600">*</span> are required.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition hover:bg-slate-200"
            aria-label="Close form"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="kk-profiling-edit-form min-h-0 flex-1 space-y-4 overflow-y-auto p-6 sm:p-8 [&_.grid]:gap-y-4 [&_label]:gap-1.5">
          {validationMessage ? <div role="alert" className="rounded-3xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{validationMessage}</div> : null}
          {message ? <p role="alert" className="text-sm font-medium text-rose-600">{message}</p> : null}

          <div>
            <h3 className="mb-4 text-lg font-semibold text-slate-950">PART I: Profile</h3>
            <p className="mt-1 text-sm text-slate-600">Please ensure the accuracy of your responses by providing truthful and complete information in all required fields.</p>
          </div>

          <div className="grid gap-x-4 gap-y-4 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <FormFieldLabel htmlFor="edit-last-name" required className="text-sm font-semibold">Last Name</FormFieldLabel>
              <input
                id="edit-last-name"
                value={form.lastName}
                onChange={(e) => setField("lastName", removeNameNumbers(e.target.value))}
                minLength={2}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <FormFieldLabel htmlFor="edit-first-name" required className="text-sm font-semibold">First Name</FormFieldLabel>
              <input
                id="edit-first-name"
                value={form.firstName}
                onChange={(e) => setField("firstName", removeNameNumbers(e.target.value))}
                minLength={2}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <FormFieldLabel htmlFor="edit-middle-name" required className="text-sm font-semibold">Middle Name</FormFieldLabel>
              <input
                id="edit-middle-name"
                value={form.middleName}
                onChange={(e) => setField("middleName", removeNameNumbers(e.target.value))}
                minLength={2}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5"><FormFieldLabel htmlFor="edit-sitio" required className="text-sm font-semibold">Sitio</FormFieldLabel><select id="edit-sitio" value={form.sitio} onChange={(e) => setField("sitio", e.target.value)} className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"><option value="">Select sitio</option>{OFFICIAL_SITIOS.map((sitio) => (<option key={sitio} value={sitio}>{sitio}</option>))}</select></div>
            <div className="flex flex-col gap-1.5"><FormFieldLabel htmlFor="edit-barangay" required className="text-sm font-semibold">Barangay</FormFieldLabel><input id="edit-barangay" value={form.barangay} readOnly className="mt-1 rounded-2xl border border-slate-300 bg-slate-100 px-4 py-3 text-sm" /></div>
            <div className="flex flex-col gap-1.5"><FormFieldLabel htmlFor="edit-municipality" required className="text-sm font-semibold">Municipality</FormFieldLabel><input id="edit-municipality" value={form.municipality} readOnly className="mt-1 rounded-2xl border border-slate-300 bg-slate-100 px-4 py-3 text-sm" /></div>
            <div className="flex flex-col gap-1.5"><FormFieldLabel htmlFor="edit-province" required className="text-sm font-semibold">Province</FormFieldLabel><input id="edit-province" value={form.province} readOnly className="mt-1 rounded-2xl border border-slate-300 bg-slate-100 px-4 py-3 text-sm" /></div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">Sex</FormFieldLabel>
              <select
                value={form.sex}
                onChange={(e) => setField("sex", e.target.value)}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              >
                <option value="">Select</option>
                <option>Male</option>
                <option>Female</option>
              </select>
            </label>
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">Birth date</FormFieldLabel>
              <input
                type="date"
                min="1995-01-01"
                max={`${new Date().getFullYear()}-12-31`}
                value={form.birthDate}
                onChange={(event) => {
                  const value = event.target.value;
                  const selectedYear = Number(value.slice(0, 4));
                  const currentYear = new Date().getFullYear();
                  if (value >= "1995-01-01" && value <= `${currentYear}-12-31` && selectedYear < currentYear) {
                    handleBirthDateChange(value);
                  }
                }}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              />
            </label>
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">Age</FormFieldLabel>
              <input
                type="number"
                value={form.age}
                readOnly
                className="mt-1 rounded-2xl border border-slate-300 bg-slate-100 px-4 py-3 text-sm text-slate-600"
              />
            </label>
          </div>

          <label className="flex flex-col">
            <FormFieldLabel htmlFor="edit-place-of-birth" required className="text-sm font-semibold">Place of Birth</FormFieldLabel>
            <input
              ref={placeOfBirthInputRef}
              id="edit-place-of-birth"
              value={form.placeOfBirth}
              onChange={(event) => setField("placeOfBirth", event.target.value)}
              onBlur={handlePlaceOfBirthBlur}
              placeholder="e.g., Baguio City or La Trinidad, Benguet"
              aria-invalid={Boolean(fieldErrors.placeOfBirth)}
              aria-describedby={fieldErrors.placeOfBirth ? "edit-place-of-birth-error" : undefined}
              className={`mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm ${
                fieldErrors.placeOfBirth
                  ? "border-rose-500 bg-rose-50/30 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20"
                  : ""
              }`}
            />
            {fieldErrors.placeOfBirth ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p id="edit-place-of-birth-error" className="mt-1.5 text-xs font-medium text-rose-600">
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

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">Email address</FormFieldLabel>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setField("email", e.target.value)}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              />
            </label>
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">Facebook account</FormFieldLabel>
              <input
                value={form.facebook}
                onChange={(e) => setField("facebook", e.target.value)}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              />
            </label>
          </div>

          <label className="flex flex-col">
            <FormFieldLabel required className="text-sm font-semibold">Contact number</FormFieldLabel>
            <input
              value={form.contactNumber}
              onChange={(e) => setField("contactNumber", keepContactNumberDigits(e.target.value))}
              inputMode="numeric"
              className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
            />
          </label>

          <div>
            <h3 className="mt-10 mb-6 text-lg font-semibold text-slate-950">PART II: Demographic Characteristics</h3>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">Civil status</FormFieldLabel>
              <select
                value={form.civilStatus}
                onChange={(e) => setField("civilStatus", e.target.value)}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              >
                <option value="">Select</option>
                <option>Single</option>
                <option>Married</option>
                <option>Widowed</option>
                <option>Annulled</option>
                <option>Divorced</option>
              </select>
            </label>
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">Youth classification</FormFieldLabel>
              <select
                value={form.youthClassification}
                onChange={(e) => setField("youthClassification", e.target.value)}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              >
                <option value="">Select</option>
                <option>In school Youth</option>
                <option>Out of School Youth</option>
                <option>Working Youth</option>
                <option>Person w/ Disability</option>
                <option>Indigenous People</option>
              </select>
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">Youth age group</FormFieldLabel>
              <select
                value={form.youthAgeGroup}
                onChange={(e) => setField("youthAgeGroup", e.target.value)}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              >
                <option value="">Select</option>
                <option>Child Youth (15-17 yrs old)</option>
                <option>Core Youth (18-24 yrs old)</option>
                <option>Young Adult (15-30 yrs old)</option>
              </select>
            </label>
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">Work status</FormFieldLabel>
              <select
                value={form.workStatus}
                onChange={(e) => setField("workStatus", e.target.value)}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              >
                <option value="">Select</option>
                <option>Employed</option>
                <option>Unemployed</option>
                <option>Self-Employed</option>
                <option>Currently looking for a Job</option>
                <option>Not Interested Looking for a Job</option>
              </select>
            </label>
          </div>

          <label className="flex flex-col">
            <FormFieldLabel required className="text-sm font-semibold">Educational background</FormFieldLabel>
            <select
              value={form.educationalBackground}
              onChange={(e) => setField("educationalBackground", e.target.value)}
              className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
            >
              <option value="">Select</option>
              <option>High school Level</option>
              <option>High school Graduate</option>
              <option>College Level</option>
            </select>
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">Registered SK voter?</FormFieldLabel>
              <select
                value={form.registeredSKVoter}
                onChange={(e) => setField("registeredSKVoter", e.target.value)}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              >
                <option value="">Select</option>
                <option>Yes</option>
                <option>No</option>
              </select>
            </label>
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">Voted last SK election?</FormFieldLabel>
              <select
                value={form.votedLastSK}
                onChange={(e) => setField("votedLastSK", e.target.value)}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              >
                <option value="">Select</option>
                <option>Yes</option>
                <option>No</option>
              </select>
            </label>
          </div>

          <label className="flex flex-col">
            <FormFieldLabel required className="text-sm font-semibold">Registered national voter?</FormFieldLabel>
            <select
              value={form.registeredNationalVoter}
              onChange={(e) => setField("registeredNationalVoter", e.target.value)}
              className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
            >
              <option value="">Select</option>
              <option>Yes</option>
              <option>No</option>
            </select>
          </label>

          <label className="flex flex-col">
            <FormFieldLabel required className="text-sm font-semibold">Attended KK Assembly?</FormFieldLabel>
            <select
              value={form.attendedKKAssembly}
              onChange={(e) => setField("attendedKKAssembly", e.target.value)}
              className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
            >
              <option value="">Select</option>
              <option>Yes</option>
              <option>No</option>
            </select>
          </label>

          {form.attendedKKAssembly === "Yes" ? (
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">If yes, how many times</FormFieldLabel>
              <input
                value={form.assemblyTimes ?? ""}
                onChange={(e) => setField("assemblyTimes", e.target.value)}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              />
            </label>
          ) : null}

          {form.attendedKKAssembly === "No" ? (
            <label className="flex flex-col">
              <FormFieldLabel required className="text-sm font-semibold">If no, why</FormFieldLabel>
              <input
                value={form.noAssemblyReason ?? ""}
                onChange={(e) => setField("noAssemblyReason", e.target.value)}
                className="mt-1 rounded-2xl border border-slate-300 px-4 py-3 text-sm"
              />
            </label>
          ) : null}

          <section className="space-y-5 border-y border-slate-200 py-5" aria-labelledby="document-management-heading">
            <div>
              <h3 id="document-management-heading" className="text-lg font-semibold text-slate-950">Document management</h3>
              <p className="mt-1 text-sm text-slate-600">Review the documents currently on file or choose replacements below.</p>
            </div>

            <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2">
              <UnifiedDocumentDropzone
                title="2x2 ID Picture"
                existingUrl={registration.photoFileUrl}
                selectedFile={selectedFiles.photo}
                accept="image/jpeg,image/jfif,.jfif,image/png,image/webp"
                helper="JPG/JFIF, PNG, or WebP (max. 10MB) · Formal 1:1 photo printed on your digital form."
                heightClassName="h-48"
                onFileChange={(file) => handleFileChange("photo", file)}
              />
              <UnifiedDocumentDropzone
                title="Birth Certificate"
                existingUrl={registration.birthCertificateFileUrl}
                selectedFile={selectedFiles.birthCertificate}
                accept="application/pdf,.pdf,image/jpeg,image/jfif,.jfif,image/png,image/webp"
                helper="PDF, JPG/JFIF, PNG, or WebP (max. 10MB)"
                heightClassName="h-48"
                onFileChange={(file) => handleFileChange("birthCertificate", file)}
              />
            </div>

            <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2">
              <div className="flex h-full min-h-[19rem] flex-col rounded-xl border border-slate-200 bg-white p-4">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    <FormFieldLabel required>Valid ID (Front and Back)</FormFieldLabel>
                  </h4>
                  <p className="mt-1 text-xs leading-snug text-slate-500">
                    Upload both sides of one valid ID.
                  </p>
                </div>
                <div className="mt-3 grid flex-1 grid-cols-2 gap-3">
                  <UnifiedDocumentDropzone
                    title="Front"
                    documentType="front_id"
                    existingUrl={registration.idFrontFileUrl}
                    selectedFile={selectedFiles.front}
                    accept="image/jpeg,image/jfif,.jfif,image/png,image/webp"
                    helper="JPG/JFIF, PNG, or WebP (max. 10MB)"
                    heightClassName="h-full min-h-[11rem]"
                    statusMessage={
                      idHashCheckStatus === "checking"
                        ? "Verifying document uniqueness..."
                        : idHashCheckError
                    }
                    statusMessageRole={
                      idHashCheckStatus === "error" || idHashCheckStatus === "duplicate"
                        ? "alert"
                        : "status"
                    }
                    firstName={form.firstName}
                    lastName={form.lastName}
                    middleInitial={form.middleName}
                    onFileChange={(file) => handleFileChange("front", file)}
                  />
                  <UnifiedDocumentDropzone
                    title="Back"
                    documentType="back_id"
                    existingUrl={registration.idBackFileUrl}
                    selectedFile={selectedFiles.back}
                    accept="image/jpeg,image/jfif,.jfif,image/png,image/webp"
                    helper="JPG/JFIF, PNG, or WebP (max. 10MB)"
                    heightClassName="h-full min-h-[11rem]"
                    profileBirthDate={form.birthDate}
                    profileAddress={[form.sitio, form.barangay, form.municipality, form.province]
                      .filter(Boolean)
                      .join(", ")}
                    frontFile={selectedFiles.front}
                    onFileChange={(file) => handleFileChange("back", file)}
                  />
                </div>
              </div>
              <UnifiedDocumentDropzone
                title="Certificate of Residency"
                documentType="certificate"
                existingUrl={registration.idSingleFileUrl}
                selectedFile={selectedFiles.single}
                accept="application/pdf,.pdf,image/jpeg,image/jfif,.jfif,image/png,image/webp"
                helper="PDF, JPG/JFIF, PNG, or WebP (max. 10MB)"
                heightClassName="h-full min-h-[19rem]"
                firstName={form.firstName}
                lastName={form.lastName}
                onFileChange={(file) => handleFileChange("single", file)}
              />
            </div>
          </section>
        </div>
        <div className="flex shrink-0 flex-col gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p className="text-sm text-slate-600">Your current status: <strong>{registration.reviewStatus}</strong></p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={onClose}
              disabled={
                isSubmitting ||
                idHashCheckStatus === "checking" ||
                idHashCheckStatus === "duplicate" ||
                idHashCheckStatus === "error"
              }
              className="inline-flex justify-center rounded-2xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSubmitting}
              aria-busy={isSubmitting}
              className="inline-flex items-center justify-center rounded-2xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <LoaderCircle className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  Resubmitting...
                </>
              ) : "Save changes & Resubmit"}
            </button>
          </div>
        </div>
      </div>

    </div>
  );
}
