"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEvent } from "react";
import Image from "next/image";
import {
  AlertCircle,
  Clock3,
  FileText,
  Loader2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  scanDocument,
  validateRecognizedText,
  type DocumentVerificationFailureReason,
  type ScanResult,
} from "@/lib/ocrValidation";
import FormFieldLabel from "@/app/components/FormFieldLabel";

export type DocumentOCRKey = "front" | "back" | "residency";
export type OcrStrategy =
  | "none"
  | "profile-picture"
  | "residency"
  | "birth-certificate"
  | "front-id"
  | "back-id"
  | "validIdFront"
  | "validIdBack";
type ScannerDocumentType =
  | "front_id"
  | "validIdFront"
  | "validIdBack"
  | "birth_certificate"
  | "certificate"
  | "profile_picture";
const MANUAL_REVIEW_MESSAGE = "Couldn't auto-verify, but you can still submit for SK review.";

export type DocumentOCRState = {
  status: "idle" | "scanning" | "success" | "needs_review" | "error";
  badgeText?: string;
  message?: string;
  errorCode?: string;
  manualReviewRequired?: boolean;
  text?: string;
  parsedDates?: string[];
  birthdateMatched?: boolean;
  file?: File | null;
};

export type DocumentVerificationState = {
  status: "idle" | "scanning" | "verified" | "error" | "manual_review_fallback";
  errorMessage: string | null;
  reason?: DocumentVerificationFailureReason;
  extractedText?: string;
  attemptNumber?: number;
};

type DocumentUploadCardProps = {
  title: string;
  required?: boolean;
  acceptedFormats: string;
  accept: string;
  maxSize: number;
  ocrStrategy: OcrStrategy;
  helperText?: string;
  verificationError?: string | null;
  verificationErrorBadge?: string;
  compact?: boolean;
  attemptCount?: number;
  onUpload: (file: File | null) => void;
  initialFile?: File | null;
  firstName?: string;
  middleInitial?: string;
  lastName?: string;
  frontFile?: File | null;
  onOcrStateChange?: (state: DocumentOCRState) => void;
  onVerificationStateChange?: (state: DocumentVerificationState) => void;
  onFailedOcrAttempt?: (reason: DocumentVerificationFailureReason) => number;
  onOcrPass?: () => void;
  cardId?: string;
};

export function evaluateDocumentOcr(
  strategy: OcrStrategy,
  text: string,
  _scannerIsValid = false,
) {
  if (strategy === "none") return { isValid: true, error: null };
  const documentType = getScannerDocumentType(strategy);
  if (!documentType) return { isValid: false, error: "Unsupported document type." };
  const result = validateRecognizedText(documentType, text);
  return {
    isValid: (result.status === "success" || result.status === "needs_review") && result.isValid,
    error: (result.status === "success" || result.status === "needs_review") && result.isValid
      ? null
      : result.message,
  };
}

function getDocumentErrorMessage(strategy: OcrStrategy, errorCode?: string) {
  if (errorCode === "FILE_TOO_LARGE") return "File must be 10 MB or smaller.";
  if (errorCode === "INVALID_FILE_FORMAT") return "Unsupported file format.";
  if (strategy === "profile-picture") return "Upload a 2x2 ID picture, not a document.";
  if (strategy === "validIdFront" || strategy === "front-id") {
    return errorCode === "NAME_MISMATCH"
      ? "ID name must match your profile."
      : "Upload the front side of a valid ID.";
  }
  if (strategy === "validIdBack" || strategy === "back-id") {
    return "Upload the back side of a valid ID.";
  }
  if (strategy === "birth-certificate") return "Upload a valid Birth Certificate.";
  if (strategy === "residency") return "Upload a Barangay Pico Certificate of Residency.";
  return "Upload a clear 2x2 ID picture.";
}

export function getCompactIdErrorMessage(
  strategy: OcrStrategy,
  errorCode?: string,
) {
  return getDocumentErrorMessage(strategy, errorCode);
}

function getScannerDocumentType(strategy: OcrStrategy): ScannerDocumentType | null {
  switch (strategy) {
    case "validIdFront":
    case "front-id":
      return "validIdFront";
    case "validIdBack":
    case "back-id":
      return "validIdBack";
    case "residency":
      return "certificate";
    case "birth-certificate":
      return "birth_certificate";
    case "profile-picture":
      return "profile_picture";
    case "none":
      return null;
  }
}

async function scanBirthCertificatePdf(file: File) {
  const pdfjs = await import("pdfjs-dist");
  if ("Worker" in window) {
    pdfjs.GlobalWorkerOptions.workerSrc =
      `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;
  }

  const loadingTask = pdfjs.getDocument({ data: await file.arrayBuffer() });
  let pdf: Awaited<typeof loadingTask.promise> | null = null;
  try {
    pdf = await loadingTask.promise;
    const recognizedTexts: string[] = [];
    const maxPages = Math.min(pdf.numPages, 3);

    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      try {
        const textContent = await page.getTextContent();
        const embeddedText = textContent.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ")
          .trim();
        if (embeddedText) recognizedTexts.push(embeddedText);

        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Could not prepare the birth certificate page for text scanning.");

        await page.render({ canvasContext: context, viewport }).promise;
        const imageBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error("Could not prepare the birth certificate page for text scanning."));
          }, "image/png");
        });
        canvas.width = 0;
        canvas.height = 0;

        const imageFile = new File([imageBlob], `birth-certificate-page-${pageNumber}.png`, {
          type: "image/png",
        });
        const result = await scanDocument(imageFile, "front_id");
        if (result.text) recognizedTexts.push(result.text);
      } finally {
        page.cleanup();
      }
    }

    return recognizedTexts.join("\n");
  } finally {
    if (pdf) await pdf.destroy();
    else await loadingTask.destroy();
  }
}

function formatFileSize(size: number) {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentUploadCard({
  title,
  required = false,
  acceptedFormats,
  accept,
  maxSize,
  ocrStrategy,
  helperText,
  verificationError,
  verificationErrorBadge,
  compact = false,
  attemptCount = 0,
  onUpload,
  initialFile,
  firstName,
  middleInitial,
  lastName,
  frontFile,
  onOcrStateChange,
  onVerificationStateChange,
  onFailedOcrAttempt,
  onOcrPass,
  cardId,
}: DocumentUploadCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const generationRef = useRef(0);
  const lastNameValidationKeyRef = useRef<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [ocrStatus, setOcrStatus] = useState<DocumentOCRState>({
    status: "idle",
    file: null,
  });
  const [verificationState, setVerificationState] = useState<DocumentVerificationState>({
    status: "idle",
    errorMessage: null,
  });
  const displayedVerificationState: DocumentVerificationState =
    verificationState.status === "manual_review_fallback"
      ? verificationState
      : verificationError
        ? { status: "error", errorMessage: verificationError, extractedText: ocrStatus.text }
        : verificationState;
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const previewUrl = useMemo(
    () => selectedFile ? URL.createObjectURL(selectedFile) : null,
    [selectedFile],
  );

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const publishOcrState = useCallback((state: DocumentOCRState) => {
    setOcrStatus(state);
    onOcrStateChange?.(state);
  }, [onOcrStateChange]);

  const publishVerificationState = useCallback((state: DocumentVerificationState) => {
    setVerificationState(state);
    onVerificationStateChange?.(state);
  }, [onVerificationStateChange]);

  const processFile = useCallback(async (file: File | null, countFailure = true) => {
    const generation = ++generationRef.current;
    setSelectedFile(file);

    if (!file) {
      onUpload(null);
      publishOcrState({ status: "idle", file: null });
      publishVerificationState({ status: "idle", errorMessage: null });
      return;
    }

    publishVerificationState({ status: "scanning", errorMessage: null });
    onUpload(file);
    const acceptedTypes = accept
      .split(",")
      .map((type) => type.trim().toLowerCase())
      .filter((type) => type.startsWith("image/") || type.startsWith("application/"));
    const fileType = file.type.toLowerCase();
    const isGenericJfif = /\.jfif$/i.test(file.name) &&
      (!fileType || fileType === "application/octet-stream");
    if (!acceptedTypes.includes(fileType) && !isGenericJfif) {
      const errorMessage = getDocumentErrorMessage(ocrStrategy, "INVALID_FILE_FORMAT");
      publishVerificationState({ status: "error", errorMessage });
      publishOcrState({
        status: "error",
        message: errorMessage,
        errorCode: "INVALID_FILE_FORMAT",
        file,
      });
      return;
    }
    if (file.size === 0 || file.size > maxSize) {
      const errorMessage = file.size > maxSize
        ? getDocumentErrorMessage(ocrStrategy, "FILE_TOO_LARGE")
        : getDocumentErrorMessage(ocrStrategy, "INVALID_IMAGE");
      publishVerificationState({ status: "error", errorMessage });
      publishOcrState({
        status: "error",
        message: errorMessage,
        errorCode: file.size > maxSize ? "FILE_TOO_LARGE" : "INVALID_IMAGE",
        file,
      });
      return;
    }

    const shouldRunOcr =
      ocrStrategy === "profile-picture" ||
      ocrStrategy === "birth-certificate" ||
      ocrStrategy === "residency" ||
      ocrStrategy === "front-id" ||
      ocrStrategy === "back-id" ||
      ocrStrategy === "validIdFront" ||
      ocrStrategy === "validIdBack";
    if (!shouldRunOcr) {
      publishOcrState({ status: "success", badgeText: "File validated", file });
      publishVerificationState({ status: "verified", errorMessage: null });
      return;
    }
    if (!file.type.startsWith("image/") && !(file.type === "application/pdf" && ocrStrategy === "birth-certificate")) {
      const reason: DocumentVerificationFailureReason = "INVALID_DOCUMENT";
      const nextAttemptNumber = countFailure
        ? onFailedOcrAttempt?.(reason) ?? attemptCount + 1
        : attemptCount;
      const manualReviewFallback = nextAttemptNumber >= 3;
      const errorMessage = getDocumentErrorMessage(ocrStrategy);
      publishOcrState({
        status: manualReviewFallback ? "needs_review" : "error",
        message: manualReviewFallback ? MANUAL_REVIEW_MESSAGE : errorMessage,
        badgeText: manualReviewFallback ? "Manual Review" : undefined,
        manualReviewRequired: manualReviewFallback,
        file,
      });
      publishVerificationState(manualReviewFallback
        ? {
            status: "manual_review_fallback",
            errorMessage: null,
            reason,
            extractedText: "",
            attemptNumber: nextAttemptNumber,
          }
        : {
            status: "error",
            errorMessage,
            reason,
            extractedText: "",
            attemptNumber: nextAttemptNumber,
          });
      return;
    }

    publishOcrState({ status: "scanning", message: "Scanning document text…", file });
    try {
      const scannerType = getScannerDocumentType(ocrStrategy);
      if (!scannerType) {
        const errorMessage = getDocumentErrorMessage(ocrStrategy, "SCANNER_UNAVAILABLE");
        publishOcrState({ status: "error", message: errorMessage, file });
        publishVerificationState({ status: "error", errorMessage });
        return;
      }
      const result: ScanResult = file.type === "application/pdf" && ocrStrategy === "birth-certificate"
        ? validateRecognizedText(
            "birth_certificate",
            await scanBirthCertificatePdf(file),
            { firstName, lastName },
          )
        : await scanDocument(
            file,
            scannerType,
            ocrStrategy === "residency" ||
              ocrStrategy === "birth-certificate" ||
              ocrStrategy === "validIdFront" ||
              ocrStrategy === "front-id"
              ? { firstName, lastName }
              : ocrStrategy === "validIdBack" || ocrStrategy === "back-id"
                ? { lastName, frontImageFile: frontFile }
                : undefined,
          );
      if (generation !== generationRef.current) return;

      const isIdStrategy =
        ocrStrategy === "validIdFront" ||
        ocrStrategy === "validIdBack" ||
        ocrStrategy === "front-id" ||
        ocrStrategy === "back-id";
      const extractedText = result.extractedText ?? result.text;
      const isReadable = (ocrStrategy === "profile-picture"
        ? Boolean(extractedText.trim())
        : extractedText.trim().length >= 10) &&
        result.reason !== "UNREADABLE" &&
        result.errorCode !== "LOW_CONFIDENCE" &&
        result.errorCode !== "SCANNER_UNAVAILABLE";
      const isValid = isReadable &&
        (result.status === "success" || result.status === "needs_review") &&
        result.isValid;
      const failureReason: DocumentVerificationFailureReason | undefined = isValid
        ? undefined
        : !isReadable
          ? "UNREADABLE"
          : result.reason ?? "INVALID_DOCUMENT";
      const applicantName = [firstName, middleInitial, lastName]
        .map((name) => name?.trim())
        .filter(Boolean)
        .join(" ");
      const errorMessage = failureReason === "UNREADABLE"
        ? ocrStrategy === "validIdBack" || ocrStrategy === "back-id"
          ? result.message || "Text is unclear. Upload a clearer file."
          : "Text is unclear. Upload a clearer file."
        : failureReason === "NAME_MISMATCH"
          ? applicantName
            ? `Name on file doesn't match ${applicantName}.`
            : "Name on file doesn't match your profile name."
          : result.message || getDocumentErrorMessage(ocrStrategy, result.errorCode);
      const nextAttemptNumber = failureReason
        ? countFailure
          ? onFailedOcrAttempt?.(failureReason) ?? attemptCount + 1
          : attemptCount
        : undefined;
      const manualReviewFallback = Boolean(
        (result.status === "needs_review" && result.isValid && isReadable) ||
          (failureReason && nextAttemptNumber !== undefined && nextAttemptNumber >= 3),
      );
      const accepted = isValid || manualReviewFallback;
      if (isValid) onOcrPass?.();
      const state: DocumentOCRState = {
        status: manualReviewFallback ? "needs_review" : isValid ? "success" : "error",
        badgeText: manualReviewFallback
          ? result.status === "needs_review"
            ? "For Manual Verification"
            : "Manual Review"
          : isValid && isIdStrategy
            ? "For Verification"
            : isValid
              ? result.badgeText
              : undefined,
        message: manualReviewFallback ? MANUAL_REVIEW_MESSAGE : isValid ? result.message : errorMessage,
        errorCode: result.errorCode,
        manualReviewRequired: manualReviewFallback,
        text: extractedText,
        parsedDates: result.parsedDates,
        birthdateMatched: result.birthdateMatched,
        file,
      };
      publishOcrState(state);
      publishVerificationState(manualReviewFallback
        ? {
            status: "manual_review_fallback",
            errorMessage: null,
            reason: failureReason,
            extractedText,
            attemptNumber: nextAttemptNumber,
          }
        : accepted
          ? { status: "verified", errorMessage: null, extractedText }
          : {
              status: "error",
              errorMessage,
              reason: failureReason,
              extractedText,
              attemptNumber: nextAttemptNumber,
            });
    } catch {
      if (generation !== generationRef.current) return;
      const errorMessage = "Text is unclear. Upload a clearer file.";
      const reason: DocumentVerificationFailureReason = "UNREADABLE";
      const nextAttemptNumber = countFailure
        ? onFailedOcrAttempt?.(reason) ?? attemptCount + 1
        : attemptCount;
      const manualReviewFallback = nextAttemptNumber >= 3;
      publishOcrState({
        status: manualReviewFallback ? "needs_review" : "error",
        message: manualReviewFallback ? MANUAL_REVIEW_MESSAGE : errorMessage,
        badgeText: manualReviewFallback ? "Manual Review" : undefined,
        errorCode: "SCANNER_UNAVAILABLE",
        manualReviewRequired: manualReviewFallback,
        file,
      });
      publishVerificationState(manualReviewFallback
        ? {
            status: "manual_review_fallback",
            errorMessage: null,
            reason,
            extractedText: "",
            attemptNumber: nextAttemptNumber,
          }
        : {
            status: "error",
            errorMessage: "Text is unclear. Upload a clearer file.",
            reason,
            extractedText: "",
            attemptNumber: nextAttemptNumber,
          });
    }
  }, [accept, acceptedFormats, attemptCount, compact, firstName, frontFile, lastName, middleInitial, maxSize, ocrStrategy, onFailedOcrAttempt, onOcrPass, onUpload, publishOcrState, publishVerificationState]);

  useEffect(() => {
    if (initialFile === null && selectedFile) {
      const timer = window.setTimeout(() => {
        generationRef.current += 1;
        setSelectedFile(null);
        publishOcrState({ status: "idle", file: null });
        publishVerificationState({ status: "idle", errorMessage: null });
      }, 0);
      return () => window.clearTimeout(timer);
    }

    if (initialFile && initialFile !== selectedFile) {
      const timer = window.setTimeout(() => void processFile(initialFile, false), 0);
      return () => window.clearTimeout(timer);
    }
  }, [initialFile, processFile, publishOcrState, publishVerificationState, selectedFile]);

  useEffect(() => {
    const scannerType = getScannerDocumentType(ocrStrategy);
    if (
      !selectedFile ||
      !scannerType ||
      verificationState.status === "scanning" ||
      !ocrStatus.text?.trim()
    ) {
      return;
    }

    const nameKey = [
      firstName?.trim() ?? "",
      middleInitial?.trim() ?? "",
      lastName?.trim() ?? "",
    ].join("\u0000");
    const validationKey = `${nameKey}\u0000${ocrStatus.errorCode ?? ""}\u0000${ocrStatus.text}`;
    if (lastNameValidationKeyRef.current === validationKey) return;
    lastNameValidationKeyRef.current = validationKey;

    const scannerCouldNotRead =
      ocrStatus.errorCode === "LOW_CONFIDENCE" ||
      ocrStatus.errorCode === "SCANNER_UNAVAILABLE";
    const result = scannerCouldNotRead
      ? null
      : validateRecognizedText(
          scannerType,
          ocrStatus.text,
          ocrStrategy === "residency" ||
            ocrStrategy === "birth-certificate" ||
            ocrStrategy === "validIdFront" ||
            ocrStrategy === "front-id"
            ? { firstName, lastName }
            : undefined,
        );
    const isValid = result?.status === "success" && result.isValid;
    const reason: DocumentVerificationFailureReason | undefined = isValid
      ? undefined
      : scannerCouldNotRead
        ? "UNREADABLE"
        : result?.reason ?? "INVALID_DOCUMENT";
    const applicantName = [firstName, middleInitial, lastName]
      .map((name) => name?.trim())
      .filter(Boolean)
      .join(" ");
    const errorMessage = reason === "UNREADABLE"
      ? "Text is unclear. Upload a clearer file."
      : reason === "NAME_MISMATCH"
        ? applicantName
          ? `Name on file doesn't match ${applicantName}.`
          : "Name on file doesn't match your profile name."
        : result?.message ?? getDocumentErrorMessage(ocrStrategy, ocrStatus.errorCode);
    const currentAttemptNumber = Math.max(
      attemptCount,
      verificationState.attemptNumber ?? 0,
    );
    const manualReviewFallback = !isValid && currentAttemptNumber >= 3;
    const isIdStrategy =
      ocrStrategy === "validIdFront" ||
      ocrStrategy === "validIdBack" ||
      ocrStrategy === "front-id" ||
      ocrStrategy === "back-id";

    publishOcrState({
      ...ocrStatus,
      status: manualReviewFallback ? "needs_review" : isValid ? "success" : "error",
      badgeText: manualReviewFallback
        ? "Manual Review"
        : isValid && isIdStrategy
          ? "For Verification"
          : isValid
            ? result?.badgeText
            : undefined,
      message: manualReviewFallback ? MANUAL_REVIEW_MESSAGE : isValid ? result?.message : errorMessage,
      manualReviewRequired: manualReviewFallback,
    });
    publishVerificationState(manualReviewFallback
      ? {
          status: "manual_review_fallback",
          errorMessage: null,
          reason,
          extractedText: ocrStatus.text,
          attemptNumber: currentAttemptNumber,
        }
      : isValid
        ? {
            status: "verified",
            errorMessage: null,
            extractedText: ocrStatus.text,
          }
        : {
            status: "error",
            errorMessage,
            reason,
            extractedText: ocrStatus.text,
            attemptNumber: currentAttemptNumber,
          });
  }, [
    attemptCount,
    firstName,
    lastName,
    middleInitial,
    ocrStatus,
    ocrStrategy,
    publishOcrState,
    publishVerificationState,
    selectedFile,
    verificationState.attemptNumber,
    verificationState.status,
  ]);

  function removeFile(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (inputRef.current) inputRef.current.value = "";
    void processFile(null);
  }

  const isPdf = selectedFile?.type === "application/pdf";
  const displayFileName = selectedFile?.name.replace(/\.[^.]+$/, "") || selectedFile?.name;
  const hasImageBackground = Boolean(selectedFile && !isPdf && previewUrl);
  const isProfilePicturePreview =
    ocrStrategy === "profile-picture" && hasImageBackground;
  const applicantName = [firstName, middleInitial, lastName]
    .map((name) => name?.trim())
    .filter(Boolean)
    .join(" ");
  const verificationErrorMessage =
    displayedVerificationState.reason === "NAME_MISMATCH"
      ? applicantName
        ? `Name on file doesn't match ${applicantName}.`
        : "Name on file doesn't match your profile name."
      : displayedVerificationState.reason === "UNREADABLE"
        ? displayedVerificationState.errorMessage ?? "Text is unclear. Upload a clearer file."
        : displayedVerificationState.errorMessage ??
          getDocumentErrorMessage(ocrStrategy, ocrStatus.errorCode);
  const isCompactIdCard = compact &&
    (ocrStrategy === "validIdFront" ||
      ocrStrategy === "validIdBack" ||
      ocrStrategy === "front-id" ||
      ocrStrategy === "back-id");
  const compactIdFeedbackMessage = displayedVerificationState.status === "manual_review_fallback"
    ? "Saved for manual SK review."
    : displayedVerificationState.reason === "UNREADABLE" &&
        (ocrStrategy === "validIdBack" || ocrStrategy === "back-id")
      ? verificationErrorMessage
      : displayedVerificationState.reason === "UNREADABLE"
        ? "Photo is unclear. Try again."
    : verificationErrorMessage;
  const feedbackMessage = isCompactIdCard
    ? compactIdFeedbackMessage
    : displayedVerificationState.status === "manual_review_fallback"
      ? MANUAL_REVIEW_MESSAGE
      : verificationErrorMessage;
  const feedbackTextClass = isCompactIdCard
    ? "max-w-full px-2 text-center text-[11px] font-medium leading-tight text-white line-clamp-2 [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]"
    : "line-clamp-1 max-w-full text-xs font-medium leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]";
  const cardHeightClass = compact
    ? "h-32 min-h-32"
    : "h-[212px] min-h-[212px]";
  const dropzoneStateClasses = selectedFile
    ? `${displayedVerificationState.status === "scanning"
        ? "border-2 border-sky-400 animate-pulse"
        : "border border-slate-200"} ${isCompactIdCard
          ? "bg-white p-1.5 text-left"
          : hasImageBackground
          ? isProfilePicturePreview
            ? "bg-transparent"
            : "bg-cover bg-center bg-no-repeat"
          : "bg-slate-700"}`
    : isDragging
      ? "border-2 border-dashed border-[var(--primary)] bg-slate-50 hover:border-[var(--primary)]"
      : "border-2 border-dashed border-slate-300 bg-white hover:border-slate-400 hover:bg-slate-50";

  return (
    <>
      <div
        id={cardId}
        aria-busy={ocrStatus.status === "scanning"}
        onDragEnter={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setIsDragging(false);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          const file = event.dataTransfer.files?.[0];
          if (file) void processFile(file);
        }}
        className={`group relative flex ${cardHeightClass} flex-col items-center justify-center overflow-hidden rounded-xl text-center transition-colors duration-200 ${dropzoneStateClasses}`}
        style={hasImageBackground && previewUrl && !isProfilePicturePreview && !isCompactIdCard
          ? { backgroundImage: `url("${previewUrl}")` }
          : undefined}
      >
        {isProfilePicturePreview && previewUrl ? (
          <Image
            src={previewUrl}
            alt=""
            fill
            unoptimized
            className="pointer-events-none absolute inset-0 z-0 h-full w-full object-cover object-center"
          />
        ) : null}
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={accept}
          aria-label={`Select ${title}`}
          aria-required={required}
          className="sr-only outline-none focus:outline-none focus:ring-0"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0] ?? null;
            event.currentTarget.value = "";
            void processFile(file);
          }}
        />
        {selectedFile && isCompactIdCard ? (
          <div className="flex h-full min-h-0 w-full flex-col gap-1">
            <div className="flex min-w-0 items-center gap-1">
              <FormFieldLabel required={required} className="shrink-0 text-[11px] font-semibold leading-tight text-slate-900">
                {title}
              </FormFieldLabel>
              <span
                className="min-w-0 flex-1 truncate text-right text-[9px] leading-tight text-slate-500"
                title={selectedFile.name}
              >
                {displayFileName} · {formatFileSize(selectedFile.size)}
              </span>
              <button
                type="button"
                onClick={removeFile}
                aria-label={`Remove ${title}`}
                title={`Remove ${title}`}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-red-600 focus:outline-none focus:ring-2 focus:ring-red-500"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setIsPreviewOpen(true)}
              aria-label={`Preview ${title}: ${selectedFile.name}`}
              className="relative min-h-0 w-full flex-1 cursor-zoom-in overflow-hidden rounded-md border border-slate-200 bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              {previewUrl && !isPdf ? (
                <Image
                  src={previewUrl}
                  alt={`${title} preview`}
                  fill
                  unoptimized
                  className="object-contain"
                />
              ) : (
                <FileText className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
              )}
            </button>
            <div className="min-h-0 shrink-0 text-center">
              {displayedVerificationState.status === "scanning" ? (
                <span role="status" className="inline-flex items-center gap-1 text-[9px] font-medium text-sky-700">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  Scanning document...
                </span>
              ) : displayedVerificationState.status === "verified" ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[9px] font-semibold text-emerald-700">
                  Verified
                </span>
              ) : displayedVerificationState.status === "manual_review_fallback" ? (
                <div>
                  <span role="status" className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[9px] font-semibold text-amber-800">
                    <Clock3 className="h-3 w-3" aria-hidden="true" />
                    For Manual Verification
                  </span>
                  <p className="text-[9px] leading-tight text-slate-600">Saved for manual SK review.</p>
                </div>
              ) : displayedVerificationState.status === "error" ? (
                <div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[9px] font-semibold text-rose-700">
                    <AlertCircle className="h-3 w-3" aria-hidden="true" />
                    {verificationErrorBadge ?? (displayedVerificationState.reason === "NAME_MISMATCH"
                      ? "Name Mismatch"
                      : displayedVerificationState.reason === "UNREADABLE"
                        ? "Unreadable File"
                        : "Invalid Document")}
                  </span>
                  <p role="alert" className="line-clamp-2 text-[9px] font-medium leading-tight text-rose-700">
                    {compactIdFeedbackMessage}
                  </p>
                </div>
              ) : helperText ? (
                <p className="truncate text-[9px] leading-tight text-slate-500">{helperText}</p>
              ) : null}
            </div>
          </div>
        ) : selectedFile ? (
          <div className="relative z-10 flex w-full flex-1 flex-col items-center justify-center">
            <button
              type="button"
              onClick={() => setIsPreviewOpen(true)}
              aria-label={`Preview ${title}: ${selectedFile.name}`}
              className={`flex w-full flex-1 cursor-zoom-in flex-col items-center justify-center gap-1.5 ${compact ? "px-3" : "px-4"} text-center text-white outline-none transition-all duration-150 ease-out active:scale-[0.99] focus:outline-none focus:ring-0`}
            >
              {isPdf ? <FileText className={`mb-1 text-white ${compact ? "h-4 w-4" : "h-6 w-6"}`} aria-hidden="true" /> : null}
              <FormFieldLabel required={required} className={`font-semibold leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.85)] ${compact ? "text-xs" : "text-sm"}`}>
                {title}
              </FormFieldLabel>
              <p
                className={`mt-1 max-w-[85%] truncate text-slate-100 [text-shadow:0_1px_3px_rgba(0,0,0,0.85)] ${compact ? "text-[10px] leading-tight" : "text-xs"}`}
                title={selectedFile.name}
              >
                {displayFileName} · {formatFileSize(selectedFile.size)}
              </p>
              {displayedVerificationState.status === "scanning" ? (
                <span
                  role="status"
                  aria-live="polite"
                  className={`inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 font-semibold text-sky-900 shadow-sm ${compact ? "text-[9px]" : "mt-1 text-xs"}`}
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  {ocrStrategy === "none" ? "Checking photo..." : "Scanning document..."}
                </span>
              ) : null}
              {displayedVerificationState.status === "verified" ? (
                <span
                  title="This file still requires in-person verification at the barangay."
                  className="inline-flex items-center gap-1 rounded-full border border-sky-200/90 bg-sky-100/95 px-2 py-0.5 text-[10px] font-semibold text-[#0F3D5C] shadow-sm"
                >
                  <Clock3 className="h-3 w-3 text-cyan-800" aria-hidden="true" />
                  For Verification
                </span>
              ) : null}
              {displayedVerificationState.status === "manual_review_fallback" ? (
                <>
                  <span
                    role="status"
                    className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800"
                  >
                    <Clock3 className="h-3 w-3" aria-hidden="true" />
                    Manual Review
                  </span>
                  <p
                    role="status"
                    className={feedbackTextClass}
                  >
                    {feedbackMessage}
                  </p>
                </>
              ) : null}
              {displayedVerificationState.status === "error" ? (
                <>
                  <span
                    role="status"
                    className={`inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-700 ${compact ? "text-[9px]" : "mt-1 text-[10px]"}`}
                  >
                    <AlertCircle className="h-3 w-3" aria-hidden="true" />
                    {verificationErrorBadge ?? (displayedVerificationState.reason === "NAME_MISMATCH"
                      ? "Name Mismatch"
                      : displayedVerificationState.reason === "UNREADABLE"
                        ? "Unreadable File"
                        : "Invalid Document")}
                  </span>
                  <p
                    role="alert"
                    className={feedbackTextClass}
                  >
                    {feedbackMessage}
                  </p>
                </>
              ) : null}
            </button>
            <button
              type="button"
              onClick={removeFile}
              aria-label={`Remove ${title}`}
              title={`Remove ${title}`}
              className="absolute right-2 top-2 z-20 inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-slate-600 shadow-sm transition-colors hover:bg-white hover:text-red-600 focus:outline-none focus:ring-2 focus:ring-red-500"
            >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <label
            htmlFor={inputId}
            className={`flex min-h-0 w-full flex-1 cursor-pointer flex-col items-center justify-center overflow-hidden text-center outline-none transition-all duration-150 ease-out active:scale-[0.99] active:bg-slate-50/60 focus:outline-none focus:ring-0 focus-within:outline-none focus-within:ring-0 ${
              compact ? "p-2" : "p-3"
            }`}
          >
            <UploadCloud
              className={`mb-1 ${compact ? "h-5 w-5" : "h-6 w-6"} text-slate-400 transition-transform duration-150 group-hover:-translate-y-0.5 group-active:scale-90`}
              aria-hidden="true"
            />
            <FormFieldLabel required={required} className="text-sm font-semibold text-slate-800">
              {title}
            </FormFieldLabel>
            <p className="mt-1 text-xs text-slate-500">
              {acceptedFormats} · Max {formatFileSize(maxSize)}
            </p>
            {helperText ? (
              <p className="mt-1 rounded bg-blue-50 px-2 py-1 text-xs leading-tight text-blue-600/80">
                {helperText}
              </p>
            ) : null}
          </label>
        )}
        {selectedFile && !isCompactIdCard ? (
          <div
            aria-hidden="true"
            className={`absolute inset-0 z-0 rounded-xl ${
              displayedVerificationState.status === "error" ? "bg-slate-900/72" : "bg-slate-900/55"
            }`}
          />
        ) : null}
        {displayedVerificationState.status === "scanning" ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-10 bg-gradient-to-b from-transparent via-sky-300/30 to-transparent animate-[kk-document-scan_2.2s_ease-in-out_infinite]"
          />
        ) : null}
      </div>

      {isPreviewOpen && selectedFile ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsPreviewOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setIsPreviewOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={`${title} preview`}
            className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-slate-900">
                  <FormFieldLabel required={required}>{title}</FormFieldLabel>
                </h2>
                <p className="truncate text-xs text-slate-500">{selectedFile.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                aria-label="Close preview"
                className="ml-4 rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-slate-100 p-4">
              {isPdf && previewUrl ? (
                <iframe title={`${title} full preview`} src={previewUrl} className="h-[75vh] w-full rounded-lg bg-white" />
              ) : previewUrl ? (
                <Image
                  src={previewUrl}
                  alt={`${title} full preview`}
                  width={1600}
                  height={1200}
                  unoptimized
                  className="max-h-[75vh] max-w-full rounded-lg object-contain"
                />
              ) : (
                <div className="flex items-center gap-2 text-sm text-slate-700">
                  <FileText className="h-6 w-6" aria-hidden="true" />
                  Preview is unavailable for this file.
                </div>
              )}
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
