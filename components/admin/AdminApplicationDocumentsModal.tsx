"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, ExternalLink, FileText, Image as ImageIcon, Loader2, X } from "lucide-react";
import { getPhotoUploadGroup } from "@/lib/skeap-upload";
import FloatingFeedback from "@/app/components/FloatingFeedback";
import { useSkeapApplicationPdfDownload } from "@/components/useSkeapApplicationPdfDownload";
import type {
  AdminApplicationDocument,
  AdminApplicationDocumentsRecord,
} from "@/lib/admin-application-documents";

type AdminApplicationDocumentsModalProps = {
  isOpen: boolean;
  application: AdminApplicationDocumentsRecord | null;
  onClose: () => void;
  onPromote?: () => void;
};

function isPdf(document: AdminApplicationDocument) {
  return document.mimeType.toLowerCase().includes("pdf") || /\.pdf(?:$|[?#])/i.test(document.fileUrl);
}

export default function AdminApplicationDocumentsModal({
  isOpen,
  application,
  onClose,
  onPromote,
}: AdminApplicationDocumentsModalProps) {
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<{
    documentId: string;
    status: "loading" | "ready" | "failed";
    previewUrl?: string;
  } | null>(null);

  const photoDocument = useMemo(
    () =>
      application?.documents.find((document) =>
        /2\s*x\s*2|id\s*picture|id\s*photo/i.test(
          `${document.requirementLabel} ${document.fileName}`,
        ),
      ) ?? null,
    [application?.documents],
  );
  const photoUpload = useMemo(
    () => getPhotoUploadGroup(application?.application?.uploadedFiles),
    [application?.application?.uploadedFiles],
  );
  const applicantPhotoUrl =
    photoDocument?.fileUrl ??
    photoUpload?.url ??
    application?.application?.photoFileUrl ??
    null;
  const applicationId = application?.id;
  const twoByTwoDocument = useMemo(
    () =>
      photoDocument ?? (
        applicationId && applicantPhotoUrl
          ? {
              id: `${applicationId}-2x2-photo`,
              requirementLabel: "2x2 ID Picture",
              fileName: photoUpload?.name || "2x2 ID Picture",
              fileUrl: applicantPhotoUrl,
              mimeType: photoUpload?.fileType || "image/*",
              screeningStatus: "Uploaded",
              isImage: true,
              verified: false,
            }
          : null
      ),
    [applicationId, applicantPhotoUrl, photoDocument, photoUpload?.fileType, photoUpload?.name],
  );
  const documents = useMemo(() => {
    if (!application) return [];
    if (photoDocument || !twoByTwoDocument) return application.documents;
    return [...application.documents, twoByTwoDocument];
  }, [application, photoDocument, twoByTwoDocument]);
  const applicantInitials =
    application?.applicantName
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "—";

  const selectedDocument = useMemo(
    () =>
      documents.find((document) => document.id === selectedDocumentId) ??
      documents[0] ??
      null,
    [documents, selectedDocumentId],
  );
  const canPromote =
    application?.noticeStatus === "Notice Sent" ||
    application?.noticeStatus === "Waiting in Queue";
  const downloadHref = application
    ? `/api/applications/${encodeURIComponent(application.id)}/download`
    : undefined;
  const { isDownloadingPdf, downloadError, setDownloadError, download } =
    useSkeapApplicationPdfDownload(downloadHref);

  useEffect(() => {
    if (
      !isOpen ||
      !selectedDocument ||
      (!selectedDocument.isImage && !isPdf(selectedDocument))
    ) return;

    const controller = new AbortController();
    let objectUrl: string | null = null;

    void fetch(selectedDocument.fileUrl, {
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
        setPreviewState({
          documentId: selectedDocument.id,
          status: "ready",
          previewUrl: objectUrl,
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Failed to load Admin application document preview:", error);
        setPreviewState({ documentId: selectedDocument.id, status: "failed" });
      });

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [isOpen, selectedDocument, selectedDocumentId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !application) return null;

  const previewMatchesSelectedDocument =
    previewState?.documentId === selectedDocument?.id;
  const isPreviewLoading =
    Boolean(selectedDocument && (selectedDocument.isImage || isPdf(selectedDocument))) &&
    (!previewMatchesSelectedDocument || previewState?.status === "loading");
  const previewSource = previewMatchesSelectedDocument
    ? previewState?.status === "ready"
      ? previewState.previewUrl
      : previewState?.status === "failed"
        ? selectedDocument?.fileUrl
        : null
    : null;

  function closeViewer() {
    setSelectedDocumentId(null);
    setPreviewState(null);
    onClose();
  }

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6">
        <button
          type="button"
          className="fixed inset-0 cursor-default"
          aria-label="Close application documents"
          onClick={closeViewer}
        />
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-application-documents-title"
          className="relative flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          <header className="flex shrink-0 flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-4">
              {applicantPhotoUrl && twoByTwoDocument ? (
                <button
                  type="button"
                  title="View 2x2 ID Picture"
                  aria-label="View 2x2 ID Picture"
                  onClick={() => {
                    if (twoByTwoDocument.id !== selectedDocumentId) {
                      setSelectedDocumentId(twoByTwoDocument.id);
                    }
                  }}
                  className="shrink-0 rounded-full"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={applicantPhotoUrl}
                    alt="2x2 ID Picture"
                    className="h-14 w-14 shrink-0 rounded-full border border-slate-200 object-cover object-top shadow-sm"
                  />
                </button>
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-100 font-semibold text-slate-700 shadow-sm">
                  {applicantInitials}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-800">
                  Admin application &amp; document viewer
                </p>
                <h2
                  id="admin-application-documents-title"
                  className="mt-1 truncate text-lg font-bold text-slate-950 sm:text-xl"
                >
                  {application.applicantName}
                </h2>
                <p className="mt-0.5 truncate text-sm text-slate-500">
                  {application.applicantEmail || "No email address on file"}
                  {application.applicantPhoneNumber ? ` · ${application.applicantPhoneNumber}` : ""}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <button
                type="button"
                onClick={() => void download()}
                disabled={isDownloadingPdf}
                aria-busy={isDownloadingPdf}
                title="Download Application (PDF)"
                className="inline-flex items-center gap-2 rounded-full bg-[#0B5563] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#094550] disabled:opacity-60"
              >
                {isDownloadingPdf ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FileText className="h-4 w-4" aria-hidden="true" />
                )}
                {isDownloadingPdf ? "Preparing PDF..." : "Download Application (PDF)"}
              </button>
              <button
                type="button"
                onClick={closeViewer}
                aria-label="Close viewer"
                className="shrink-0 rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </header>

          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.2fr)] lg:overflow-hidden">
            <aside className="min-h-0 border-b border-slate-200 lg:overflow-y-auto lg:border-b-0 lg:border-r">
              <div className="space-y-5 p-4 sm:p-5">
                <section>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-bold text-slate-900">Application summary</h3>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                      {application.status}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">School</dt>
                      <dd className="mt-1 font-medium text-slate-900">{application.school || "Not provided"}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Age</dt>
                      <dd className="mt-1 font-medium text-slate-900">{application.age ?? "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Education level</dt>
                      <dd className="mt-1 font-medium text-slate-900">{application.educationLevel || "Not provided"}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Course / year</dt>
                      <dd className="mt-1 font-medium text-slate-900">
                        {[application.currentCourse, application.yearLevel].filter(Boolean).join(" · ") || "Not provided"}
                      </dd>
                    </div>
                    {application.waitlistPosition != null ? (
                      <>
                        <div>
                          <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Waitlist rank</dt>
                          <dd className="mt-1 font-bold text-slate-900">#{application.waitlistPosition}</dd>
                        </div>
                        <div>
                          <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Notice status</dt>
                          <dd className="mt-1 font-semibold text-slate-900">{application.noticeStatus ?? "Waiting in Queue"}</dd>
                        </div>
                        {application.noticeStatus === "Notice Sent" && application.noticeDeadline ? (
                          <div className="col-span-2">
                            <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Physical cross-matching deadline
                            </dt>
                            <dd className="mt-1 font-medium text-slate-900">
                              {new Date(application.noticeDeadline).toLocaleString("en-US", {
                                dateStyle: "medium",
                                timeStyle: "short",
                                timeZone: "Asia/Manila",
                              })}{" "}
                              <span className="text-slate-500">PHT</span>
                            </dd>
                          </div>
                        ) : null}
                        <p className="col-span-2 text-[11px] text-slate-500">
                          Cross-match original documents and CTCs at Barangay Pico Hall before promotion.
                        </p>
                      </>
                    ) : null}
                    <div className="col-span-2">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Submitted</dt>
                      <dd className="mt-1 font-medium text-slate-900">
                        {new Date(application.submittedAt).toLocaleString("en-US", {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </dd>
                    </div>
                  </dl>
                </section>

                <section>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-bold text-slate-900">Submitted documents</h3>
                    <span className="text-xs text-slate-500">{documents.length} files</span>
                  </div>
                  {documents.length ? (
                    <ul className="space-y-2">
                      {documents.map((document) => (
                        <li key={document.id}>
                          <button
                            type="button"
                            onClick={() => {
                              if (document.id !== selectedDocumentId) {
                                setPreviewState(null);
                                setSelectedDocumentId(document.id);
                              }
                            }}
                            aria-pressed={selectedDocumentId === document.id}
                            className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                              selectedDocumentId === document.id
                                ? "border-cyan-700 bg-cyan-50/70"
                                : "border-slate-200 bg-white hover:bg-slate-50"
                            }`}
                          >
                            <span className="mt-0.5 text-cyan-800">
                              {document.isImage ? (
                                <ImageIcon className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                <FileText className="h-4 w-4" aria-hidden="true" />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-semibold text-slate-900">
                                {document.requirementLabel}
                              </span>
                              <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                                {document.fileName} · {document.mimeType}
                              </span>
                              <span className="mt-1 block text-[11px] font-medium text-slate-600">
                                {document.screeningStatus}
                              </span>
                              {document.ocrNameMessage ? (
                                <span className="mt-1 block text-[11px] text-amber-800">{document.ocrNameMessage}</span>
                              ) : null}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-xs text-slate-500">
                      No uploaded documents are available for this application.
                    </p>
                  )}
                </section>
              </div>
            </aside>

            <section className="flex min-h-[22rem] min-w-0 flex-col bg-slate-100 lg:min-h-0">
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-bold text-slate-900">
                    {selectedDocument?.requirementLabel ?? "Document preview"}
                  </h3>
                  <p className="truncate text-xs text-slate-500">{selectedDocument?.fileName ?? "Select a file to preview"}</p>
                </div>
                {selectedDocument ? (
                  <a
                    href={selectedDocument.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    Open file
                  </a>
                ) : null}
              </div>
              <div className="flex min-h-0 flex-1 items-center justify-center p-3">
                {isPreviewLoading ? (
                  <p className="text-sm text-slate-500">Loading document preview...</p>
                ) : selectedDocument?.fileUrl ? (
                  selectedDocument.isImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={previewSource ?? selectedDocument.fileUrl}
                      alt={selectedDocument.requirementLabel}
                      className="max-h-full max-w-full rounded-lg object-contain shadow-sm"
                    />
                  ) : isPdf(selectedDocument) ? (
                    <iframe
                      key={selectedDocument.id}
                      src={previewSource ?? selectedDocument.fileUrl}
                      title={`${selectedDocument.requirementLabel} PDF preview`}
                      className="h-full min-h-[20rem] w-full rounded-lg border border-slate-200 bg-white"
                    />
                  ) : (
                    <div className="max-w-sm text-center">
                      <FileText className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
                      <p className="mt-3 text-sm font-semibold text-slate-800">Preview not available for this file type</p>
                      <a
                        href={selectedDocument.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-3 inline-flex items-center gap-2 rounded-lg bg-cyan-800 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-900"
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                        Open or download document
                      </a>
                    </div>
                  )
                ) : (
                  <div className="text-center text-sm text-slate-500">
                    <FileText className="mx-auto h-10 w-10 text-slate-300" aria-hidden="true" />
                    <p className="mt-3">Select a submitted document to preview it here.</p>
                  </div>
                )}
              </div>
            </section>
          </div>

          <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
            {onPromote && canPromote ? (
              <button
                type="button"
                onClick={onPromote}
                className="rounded-lg bg-[#0D4F6B] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0A3D54]"
              >
                Promote to Grantee
              </button>
            ) : null}
            <button
              type="button"
              onClick={closeViewer}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            >
              Close
            </button>
          </footer>
        </section>
      </div>
      {downloadError ? (
        <FloatingFeedback
          message={downloadError}
          type="error"
          onDismiss={() => setDownloadError(null)}
        />
      ) : null}
    </>
  );
}
