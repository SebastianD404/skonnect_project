"use client";

import { useState } from "react";

type PdfDownloadPayload = {
  error?: unknown;
  filename?: unknown;
  pdfBase64?: unknown;
};

function isPayload(value: unknown): value is PdfDownloadPayload {
  return typeof value === "object" && value !== null;
}

export function useSkeapApplicationPdfDownload(downloadHref?: string) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  async function download() {
    if (!downloadHref || isDownloading) return;

    setIsDownloading(true);
    setDownloadError(null);
    let objectUrl: string | null = null;

    try {
      const response = await fetch(downloadHref, { cache: "no-store" });
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new Error("The server did not return a valid PDF download response.");
      }

      if (!response.ok) {
        const message = isPayload(payload) && typeof payload.error === "string"
          ? payload.error
          : "Failed to generate PDF. Please try again.";
        throw new Error(message);
      }

      if (
        !isPayload(payload) ||
        typeof payload.filename !== "string" ||
        !payload.filename ||
        typeof payload.pdfBase64 !== "string" ||
        !payload.pdfBase64
      ) {
        throw new Error("The server did not return a valid PDF download.");
      }

      const binary = atob(payload.pdfBase64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
        throw new Error("The server did not return a valid PDF file.");
      }

      const blob = new Blob([bytes], { type: "application/pdf" });
      objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = payload.filename;
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();

      const downloadedUrl = objectUrl;
      objectUrl = null;
      window.setTimeout(() => URL.revokeObjectURL(downloadedUrl), 1000);
    } catch (error) {
      console.error("Failed to download SKEAP application PDF:", error);
      setDownloadError(
        error instanceof Error ? error.message : "Failed to generate PDF. Please try again."
      );
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setIsDownloading(false);
    }
  }

  return { isDownloading, downloadError, setDownloadError, download };
}
