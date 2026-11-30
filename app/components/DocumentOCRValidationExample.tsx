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
  type DocumentVerificationFailureReason,
  type ScanResult,
} from "@/lib/ocrValidation";
import { doesOcrTextMatchName } from "@/lib/ocrNameVerification";
import FormFieldLabel from "@/app/components/FormFieldLabel";

export type DocumentOCRKey = "front" | "back" | "residency";
export type OcrStrategy =
  | "none"
  | "residency"
  | "birth-certificate"
  | "front-id"
  | "back-id"
  | "validIdFront"
  | "validIdBack";
type ScannerDocumentType = "front_id" | "validIdFront" | "validIdBack" | "certificate";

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
  compact?: boolean;
  attemptCount?: number;
  onUpload: (file: File | null) => void;
  initialFile?: File | null;
  firstName?: string;
  middleInitial?: string;
  lastName?: string;
  onOcrStateChange?: (state: DocumentOCRState) => void;
  onVerificationStateChange?: (state: DocumentVerificationState) => void;
  onFailedOcrAttempt?: (reason: DocumentVerificationFailureReason) => number;
  cardId?: string;
};

export function evaluateDocumentOcr(
  strategy: OcrStrategy,
  text: string,
  scannerIsValid = false,
) {
  const normalizedText = text.toLowerCase();

  switch (strategy) {
    case "residency":
      return scannerIsValid
        ? { isValid: true, error: null }
        : {
            isValid: false,
            error: "Upload a Barangay Pico Certificate of Residency.",
          };
    case "birth-certificate":
      return /\b(birth|registry)\b/i.test(normalizedText)
        ? { isValid: true, error: null }
        : { isValid: false, error: "Upload a valid Birth Certificate." };
    case "validIdFront":
    case "front-id":
      return scannerIsValid
        ? { isValid: true, error: null }
        : { isValid: false, error: "Upload the front side of a valid ID." };
    case "validIdBack":
    case "back-id":
      return scannerIsValid
        ? { isValid: true, error: null }
        : { isValid: false, error: "Upload the back side of a valid ID." };
    case "none":
      return { isValid: true, error: null };
  }
}

function getDocumentErrorMessage(strategy: OcrStrategy, errorCode?: string) {
  if (errorCode === "FILE_TOO_LARGE") return "File must be 10 MB or smaller.";
  if (errorCode === "INVALID_FILE_FORMAT") return "Unsupported file format.";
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
  return "Upload a clear 2x2 ID photo.";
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
      return "front_id";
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
  compact = false,
  attemptCount = 0,
  onUpload,
  initialFile,
  firstName,
  middleInitial,
  lastName,
  onOcrStateChange,
  onVerificationStateChange,
  onFailedOcrAttempt,
  cardId,
}: DocumentUploadCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const generationRef = useRef(0);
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
  const displayedVerificationState: DocumentVerificationState = verificationError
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
      const message = manualReviewFallback
        ? "Auto-check couldn't verify after 3 tries. Attached for manual SK review."
        : errorMessage;
      publishOcrState({
        status: manualReviewFallback ? "needs_review" : "error",
        message,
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
        ? {
            success: true,
            text: await scanBirthCertificatePdf(file),
            status: "success" as const,
            isValid: true,
            matchedKeywords: [],
            badgeText: "Text extracted",
            message: "",
            errorCode: undefined,
            parsedDates: undefined,
            birthdateMatched: undefined,
          }
        : await scanDocument(file, scannerType);
      if (generation !== generationRef.current) return;

      const isIdStrategy =
        ocrStrategy === "validIdFront" ||
        ocrStrategy === "validIdBack" ||
        ocrStrategy === "front-id" ||
        ocrStrategy === "back-id";
      const evaluation = ocrStrategy === "residency" || isIdStrategy
        ? null
        : evaluateDocumentOcr(
            ocrStrategy,
            result.text,
            result.status === "success" && result.isValid,
          );
      const extractedText = result.extractedText ?? result.text;
      const isReadable = extractedText.trim().length >= 10 &&
        result.reason !== "UNREADABLE";
      const requiresManualReview =
        isIdStrategy &&
        result.status === "needs_review" &&
        result.errorCode === "LOW_CONFIDENCE" &&
        isReadable;
      const documentTypeIsValid = isReadable && (
        evaluation?.isValid ??
        ((result.status === "success" && result.isValid) || requiresManualReview)
      );
      const shouldCheckName =
        ocrStrategy === "residency" ||
        ocrStrategy === "birth-certificate" ||
        ocrStrategy === "validIdFront" ||
        ocrStrategy === "front-id";
      const hasApplicantName = Boolean(firstName?.trim() && lastName?.trim());
      const nameMismatch = documentTypeIsValid &&
        shouldCheckName &&
        hasApplicantName &&
        !doesOcrTextMatchName(firstName ?? "", lastName ?? "", extractedText);
      const reason: DocumentVerificationFailureReason | undefined = !isReadable
        ? "UNREADABLE"
        : evaluation
          ? evaluation.isValid ? undefined : "INVALID_DOCUMENT"
          : result.reason ?? (documentTypeIsValid ? undefined : "INVALID_DOCUMENT");
      const failureReason = nameMismatch ? "NAME_MISMATCH" : reason;
      const isValid = documentTypeIsValid && !nameMismatch;
      const applicantName = [firstName, middleInitial, lastName]
        .map((name) => name?.trim())
        .filter(Boolean)
        .join(" ");
      const errorMessage = failureReason === "UNREADABLE"
        ? "Text is unclear. Upload a clearer photo or scan."
        : failureReason === "NAME_MISMATCH"
          ? applicantName
            ? `Name on file doesn't match ${applicantName}.`
            : "Name on file doesn't match your profile name."
          : evaluation?.error ?? getDocumentErrorMessage(ocrStrategy, result.errorCode);
      const nextAttemptNumber = failureReason
        ? countFailure
          ? onFailedOcrAttempt?.(failureReason) ?? attemptCount + 1
          : attemptCount
        : undefined;
      const manualReviewFallback = Boolean(
        failureReason && nextAttemptNumber !== undefined && nextAttemptNumber >= 3,
      );
      const accepted = isValid || manualReviewFallback;
      const fallbackMessage =
        "Auto-check couldn't verify after 3 tries. Attached for manual SK review.";
      const state: DocumentOCRState = {
        status: manualReviewFallback ? "needs_review" : isValid ? "success" : "error",
        badgeText: manualReviewFallback
          ? "Manual Review"
          : isValid && isIdStrategy
            ? "For Verification"
            : isValid
              ? result.badgeText
              : undefined,
        message: manualReviewFallback ? fallbackMessage : isValid ? result.message : errorMessage,
        errorCode: evaluation?.error ? "DOCUMENT_STRATEGY_FAILED" : result.errorCode,
        manualReviewRequired:
          manualReviewFallback || (isIdStrategy && result.status === "needs_review"),
        text: result.text,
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
      const isIdStrategy =
        ocrStrategy === "validIdFront" ||
        ocrStrategy === "validIdBack" ||
        ocrStrategy === "front-id" ||
        ocrStrategy === "back-id";
      const errorMessage = isIdStrategy
        ? "Could not verify ID. Please try again."
        : getDocumentErrorMessage(ocrStrategy, "SCANNER_UNAVAILABLE");
      const reason: DocumentVerificationFailureReason = "UNREADABLE";
      const nextAttemptNumber = countFailure
        ? onFailedOcrAttempt?.(reason) ?? attemptCount + 1
        : attemptCount;
      const manualReviewFallback = nextAttemptNumber >= 3;
      const fallbackMessage =
        "Auto-check couldn't verify after 3 tries. Attached for manual SK review.";
      publishOcrState({
        status: manualReviewFallback ? "needs_review" : "error",
        message: manualReviewFallback ? fallbackMessage : errorMessage,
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
            errorMessage: "Text is unclear. Upload a clearer photo or scan.",
            reason,
            extractedText: "",
            attemptNumber: nextAttemptNumber,
          });
    }
  }, [accept, acceptedFormats, attemptCount, compact, firstName, lastName, middleInitial, maxSize, ocrStrategy, onFailedOcrAttempt, onUpload, publishOcrState, publishVerificationState]);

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

  function removeFile(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (inputRef.current) inputRef.current.value = "";
    void processFile(null);
  }

  const isPdf = selectedFile?.type === "application/pdf";
  const displayFileName = selectedFile?.name.replace(/\.[^.]+$/, "") || selectedFile?.name;
  const hasImageBackground = Boolean(selectedFile && !isPdf && previewUrl);
  const applicantName = [firstName, middleInitial, lastName]
    .map((name) => name?.trim())
    .filter(Boolean)
    .join(" ");
  const hasAttemptFeedback = displayedVerificationState.status === "manual_review_fallback" ||
    (displayedVerificationState.status === "error" &&
      displayedVerificationState.attemptNumber !== undefined &&
      displayedVerificationState.attemptNumber > 0);
  const verificationErrorMessage =
    displayedVerificationState.reason === "NAME_MISMATCH"
      ? applicantName
        ? `Name on file doesn't match ${applicantName}.`
        : "Name on file doesn't match your profile name."
      : displayedVerificationState.reason === "UNREADABLE"
        ? "Text is unclear. Upload a clearer photo or scan."
        : displayedVerificationState.errorMessage ??
          getDocumentErrorMessage(ocrStrategy, ocrStatus.errorCode);
  const cardHeightClass = compact
    ? hasAttemptFeedback ? "min-h-40" : "min-h-32"
    : hasAttemptFeedback ? "min-h-56" : "min-h-52";
  const dropzoneStateClasses = selectedFile
    ? `${displayedVerificationState.status === "scanning"
        ? "border-2 border-sky-400 animate-pulse"
        : "border border-slate-200"} ${hasImageBackground ? "bg-cover bg-center bg-no-repeat" : "bg-slate-700"}`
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
        style={hasImageBackground && previewUrl ? { backgroundImage: `url("${previewUrl}")` } : undefined}
      >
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
        {selectedFile ? (
          <div className="relative z-10 flex w-full flex-1 flex-col items-center justify-center">
            <button
              type="button"
              onClick={() => setIsPreviewOpen(true)}
              aria-label={`Preview ${title}: ${selectedFile.name}`}
              className={`flex w-full flex-1 cursor-zoom-in flex-col items-center justify-center text-center outline-none transition-all duration-150 ease-out active:scale-[0.99] focus:outline-none focus:ring-0 ${
                compact ? "gap-1 px-2.5 py-4" : "px-3 py-5"
              } text-white`}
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
              {displayedVerificationState.status === "manual_review_fallback" ? (
                <>
                  <span
                    role="status"
                    className={`inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 ${compact ? "text-[9px]" : "mt-1 text-[10px]"}`}
                  >
                    <Clock3 className="h-3 w-3" aria-hidden="true" />
                    Manual Review
                  </span>
                  <p
                    role="status"
                    className={compact
                      ? "mt-2 max-w-[92%] text-center text-[10px] font-medium leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]"
                      : "mt-2 max-w-[88%] text-center text-xs font-medium leading-relaxed text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]"}
                  >
                    Auto-check couldn&apos;t verify after 3 tries. Attached for manual SK review.
                  </p>
                </>
              ) : null}
              {displayedVerificationState.status === "verified" ? (
                <span
                  title="This file still requires in-person verification at the barangay."
                  className={`inline-flex items-center gap-1 rounded-full border border-sky-200/90 bg-sky-100/95 font-semibold text-[#0F3D5C] shadow-sm ${compact ? "px-2 py-0.5 text-[9px]" : "mt-1 px-2 py-0.5 text-[10px]"}`}
                >
                  <Clock3 className="h-3 w-3 text-cyan-800" aria-hidden="true" />
                  For Verification
                </span>
              ) : null}
              {displayedVerificationState.status === "error" ? (
                <>
                  <span
                    role="status"
                    className={`inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-700 ${compact ? "text-[9px]" : "mt-1 text-[10px]"}`}
                  >
                    <AlertCircle className="h-3 w-3" aria-hidden="true" />
                    {displayedVerificationState.reason === "NAME_MISMATCH"
                      ? "Name Mismatch"
                      : displayedVerificationState.reason === "UNREADABLE"
                        ? "Unreadable File"
                        : "Invalid Document"}
                  </span>
                  <p
                    role="alert"
                    className={compact
                      ? "mt-2 max-w-[92%] line-clamp-2 text-center text-[11px] font-medium leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]"
                      : "mt-3 max-w-[88%] line-clamp-2 text-center text-xs font-medium leading-relaxed text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]"}
                  >
                    {verificationErrorMessage}
                  </p>
                  {displayedVerificationState.attemptNumber === 1 ||
                  displayedVerificationState.attemptNumber === 2 ? (
                    <p
                      role="status"
                      className={compact
                        ? "mt-1 max-w-[92%] text-center text-[9px] font-medium leading-tight text-amber-100 [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]"
                        : "mt-1 max-w-[88%] text-center text-[10px] font-medium leading-tight text-amber-100 [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]"}
                    >
                      {displayedVerificationState.attemptNumber === 1
                        ? "Attempt 1 of 3 — please check the file and try again."
                        : "Attempt 2 of 3 — if your next upload isn't auto-verified, we'll attach it for manual SK review."}
                    </p>
                  ) : null}
                </>
              ) : null}
            </button>
            <button
              type="button"
              onClick={removeFile}
              aria-label={`Remove ${title}`}
              title={`Remove ${title}`}
              className={`absolute right-2 top-2 z-20 inline-flex items-center justify-center rounded-full bg-white/90 text-slate-600 shadow-sm transition-colors hover:bg-white hover:text-red-600 focus:outline-none focus:ring-2 focus:ring-red-500 ${compact ? "h-6 w-6" : "h-7 w-7"}`}
            >
              <X className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} aria-hidden="true" />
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
        {selectedFile ? (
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
