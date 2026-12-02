"use client";

import { useState } from "react";

type PdfDownloadPayload = {
  error?: unknown;
  filename?: unknown;
  pdfBase64?: unknown;
};

const GENERIC_DOWNLOAD_ERROR = "Failed to generate SKEAP Application PDF. Please try again.";
const SAFE_DOWNLOAD_ERRORS = new Set([
  "Unauthorized",
  "Your session has expired. Please sign in again.",
  "You do not have permission to download this application.",
  "Application ID is required.",
  "Missing or invalid application ID",
  "Application not found",
  "The generated application file is not a valid PDF. Please try again.",
]);

function isPayload(value: unknown): value is PdfDownloadPayload {
  return typeof value === "object" && value !== null;
}

function safeDownloadError(message: unknown) {
  if (typeof message !== "string") return GENERIC_DOWNLOAD_ERROR;
  const trimmed = message.trim();
  return SAFE_DOWNLOAD_ERRORS.has(trimmed) ? trimmed : GENERIC_DOWNLOAD_ERROR;
}

function filenameFromDisposition(value: string | null) {
  if (!value) return "SKEAP-Application.pdf";
  const encoded = value.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const plain = value.match(/filename="?([^";]+)"?/i)?.[1];
  let filename = encoded ?? plain ?? "";
  try {
    filename = decodeURIComponent(filename);
  } catch {
    filename = plain ?? "";
  }
  const safeFilename = filename.replace(/[\\/"\r\n]/g, "").trim();
  return safeFilename || "SKEAP-Application.pdf";
}

export function useSkeapApplicationPdfDownload(downloadHref?: string) {
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  async function download() {
    if (!downloadHref || isDownloadingPdf) return;

    setIsDownloadingPdf(true);
    setDownloadError(null);
    let objectUrl: string | null = null;
    let handledHttpError = false;

    try {
      const response = await fetch(downloadHref, { cache: "no-store" });
      if (!response.ok) {
        handledHttpError = true;
        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          payload = null;
        }
        const message = isPayload(payload) ? safeDownloadError(payload.error) : GENERIC_DOWNLOAD_ERROR;
        throw new Error(message);
      }

      const contentType = response.headers?.get?.("content-type")?.split(";")[0]?.trim().toLowerCase();
      let bytes: Uint8Array;
      let filename: string;
      if (contentType === "application/pdf") {
        bytes = new Uint8Array(await (await response.blob()).arrayBuffer());
        filename = filenameFromDisposition(response.headers.get("content-disposition"));
      } else {
        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          throw new Error(GENERIC_DOWNLOAD_ERROR);
        }
        if (
          !isPayload(payload) ||
          typeof payload.filename !== "string" ||
          !payload.filename ||
          typeof payload.pdfBase64 !== "string" ||
          !payload.pdfBase64
        ) {
          throw new Error(GENERIC_DOWNLOAD_ERROR);
        }

        const binary = atob(payload.pdfBase64);
        bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) {
          bytes[index] = binary.charCodeAt(index);
        }
        filename = payload.filename;
      }
      if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
        throw new Error(GENERIC_DOWNLOAD_ERROR);
      }

      const pdfBuffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(pdfBuffer).set(bytes);
      const blob = new Blob([pdfBuffer], { type: "application/pdf" });
      objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();

      const downloadedUrl = objectUrl;
      objectUrl = null;
      window.setTimeout(() => URL.revokeObjectURL(downloadedUrl), 1000);
    } catch (error) {
      if (handledHttpError) {
        console.warn("SKEAP application PDF request was rejected.");
      } else {
        console.error("SKEAP application PDF download failed.");
      }
      setDownloadError(handledHttpError && error instanceof Error
        ? safeDownloadError(error.message)
        : GENERIC_DOWNLOAD_ERROR);
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setIsDownloadingPdf(false);
    }
  }

  return { isDownloadingPdf, downloadError, setDownloadError, download };
}
