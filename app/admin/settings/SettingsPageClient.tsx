"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw, Save, Upload, X } from "lucide-react";
import {
  ACTIVE_SKEAP_EDUCATION_LEVELS,
  SKEAP_EDUCATION_LEVEL_OPTIONS,
  parseSkeapEducationLevelCodes,
  type SkeapEducationLevelCode,
} from "@/lib/skeap-education";
import FloatingFeedback from "@/app/components/FloatingFeedback";
import SkeapEducationLevelsSettings from "@/app/admin/settings/SkeapEducationLevelsSettings";

type SettingsResponse = {
  error?: string;
  fullName?: string;
  email?: string;
  waitlistOfferDays?: number;
  granteeComplianceProbationDays?: number;
  activeSkeapEducationLevels?: SkeapEducationLevelCode[];
  settings?: { inquiryAlerts?: boolean; submissionAlerts?: boolean };
  reminderSettings?: { skeapReminderOffsets?: string };
};

const DEFAULT_STATE = {
  fullName: "",
  email: "",
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
  inquiryAlerts: true,
  submissionAlerts: true,
  skeapReminderOffsets: "7, 3, 1",
  waitlistOfferDays: "7",
  granteeComplianceProbationDays: "30",
};

const INPUT_CLASSES =
  "w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-600/20 disabled:cursor-wait disabled:bg-slate-100";

function haveSameEducationLevels(
  left: readonly SkeapEducationLevelCode[],
  right: readonly SkeapEducationLevelCode[],
) {
  return left.length === right.length && left.every((level) => right.includes(level));
}

async function readSettingsResponse(response: Response): Promise<SettingsResponse> {
  const text = await response.text();
  if (!text.trim()) {
    throw new Error(`Settings service returned an empty response (HTTP ${response.status}). Please try again.`);
  }

  try {
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Invalid response format.");
    }
    return data as SettingsResponse;
  } catch {
    throw new Error(`Settings service returned an invalid response (HTTP ${response.status}). Please try again.`);
  }
}

export default function SettingsPageClient({
  dateLabel,
  initialHeroImageUrl,
}: {
  dateLabel: string;
  initialHeroImageUrl?: string | null;
}) {
  const [formState, setFormState] = useState(DEFAULT_STATE);
  const [savedState, setSavedState] = useState(DEFAULT_STATE);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeSkeapEducationLevels, setActiveSkeapEducationLevels] = useState<SkeapEducationLevelCode[]>([
    ...ACTIVE_SKEAP_EDUCATION_LEVELS,
  ]);
  const [savedSkeapEducationLevels, setSavedSkeapEducationLevels] = useState<SkeapEducationLevelCode[]>([
    ...ACTIVE_SKEAP_EDUCATION_LEVELS,
  ]);
  const heroFileInputRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const cropDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const [heroImageUrl, setHeroImageUrl] = useState<string | null>(initialHeroImageUrl ?? null);
  const [heroImagePreview, setHeroImagePreview] = useState<string | null>(initialHeroImageUrl ?? null);
  const [heroPreviewFailed, setHeroPreviewFailed] = useState(false);
  const [heroImageBusy, setHeroImageBusy] = useState(false);
  const [cropImageUrl, setCropImageUrl] = useState<string | null>(null);
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const [cropViewportSize, setCropViewportSize] = useState({ width: 0, height: 0 });
  const [cropNaturalSize, setCropNaturalSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (!cropModalOpen || !viewportRef.current) return;
    const viewport = viewportRef.current;
    const updateSize = () => {
      setCropViewportSize({ width: viewport.clientWidth, height: viewport.clientHeight });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [cropModalOpen, cropImageUrl]);

  useEffect(() => {
    const loadSettings = async () => {
      setLoading(true);
      setErrorMessage(null);
      try {
        const response = await fetch("/api/admin-settings");
        const data = await readSettingsResponse(response);
        if (!response.ok) {
          throw new Error(data.error || "Unable to load settings.");
        }
        const loadedEducationLevels = parseSkeapEducationLevelCodes(data.activeSkeapEducationLevels);
        if (!loadedEducationLevels?.length) {
          throw new Error("The current SKEAP cycle has no valid education categories configured.");
        }
        const loadedState = {
          ...DEFAULT_STATE,
          fullName: data.fullName ?? DEFAULT_STATE.fullName,
          email: data.email ?? DEFAULT_STATE.email,
          inquiryAlerts: data.settings?.inquiryAlerts ?? DEFAULT_STATE.inquiryAlerts,
          submissionAlerts: data.settings?.submissionAlerts ?? DEFAULT_STATE.submissionAlerts,
          skeapReminderOffsets: data.reminderSettings?.skeapReminderOffsets ?? DEFAULT_STATE.skeapReminderOffsets,
          waitlistOfferDays: String(data.waitlistOfferDays ?? DEFAULT_STATE.waitlistOfferDays),
          granteeComplianceProbationDays: String(
            data.granteeComplianceProbationDays ?? DEFAULT_STATE.granteeComplianceProbationDays,
          ),
        };
        setFormState(loadedState);
        setSavedState(loadedState);
        setActiveSkeapEducationLevels(loadedEducationLevels);
        setSavedSkeapEducationLevels(loadedEducationLevels);
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : "Unable to load settings.");
      } finally {
        setLoading(false);
      }
    };

    loadSettings();
  }, []);

  const handleChange = (field: keyof typeof formState, value: string | boolean) => {
    setFormState((prev) => ({ ...prev, [field]: value }));
  };

  const handleEducationLevelToggle = (code: SkeapEducationLevelCode, checked: boolean) => {
    setActiveSkeapEducationLevels((current) => {
      const next = checked
        ? [...current, code]
        : current.filter((level) => level !== code);
      return SKEAP_EDUCATION_LEVEL_OPTIONS
        .map((option) => option.value)
        .filter((level) => next.includes(level));
    });
  };

  const clampCropOffset = (x: number, y: number, zoom = cropZoom) => {
    const { width, height } = cropViewportSize;
    const { width: imageWidth, height: imageHeight } = cropNaturalSize;
    if (!width || !height || !imageWidth || !imageHeight) return { x: 0, y: 0 };
    const scale = Math.max(width / imageWidth, height / imageHeight) * zoom;
    const maxX = Math.max(0, (imageWidth * scale - width) / 2);
    const maxY = Math.max(0, (imageHeight * scale - height) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const handleHeroImageSelect = (file: File | undefined) => {
    if (!file) return;
    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      setErrorMessage("Only JPG, PNG, and WebP images are allowed.");
      if (heroFileInputRef.current) heroFileInputRef.current.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMessage("Image must be 5 MB or smaller.");
      if (heroFileInputRef.current) heroFileInputRef.current.value = "";
      return;
    }
    if (cropImageUrl) URL.revokeObjectURL(cropImageUrl);
    const nextImageUrl = URL.createObjectURL(file);
    setCropImageUrl(nextImageUrl);
    setCropNaturalSize({ width: 0, height: 0 });
    setCropOffset({ x: 0, y: 0 });
    setCropZoom(1);
    setCropModalOpen(true);
    setErrorMessage(null);
    if (heroFileInputRef.current) heroFileInputRef.current.value = "";
  };

  const uploadHeroImage = async (file: File) => {
    setHeroImageBusy(true);
    setStatusMessage(null);
    setErrorMessage(null);
    const previewUrl = URL.createObjectURL(file);
    setHeroPreviewFailed(false);
    setHeroImagePreview(previewUrl);
    try {
      const formData = new FormData();
      formData.set("file", file);
      const response = await fetch("/api/admin/settings/hero-image", {
        method: "POST",
        body: formData,
      });
      const data = (await response.json()) as { heroImageUrl?: string; error?: string };
      if (!response.ok) {
        throw new Error(data.error || "Failed to upload the hero image.");
      }
      setHeroImageUrl(data.heroImageUrl ?? null);
      setHeroImagePreview(data.heroImageUrl ?? null);
      setHeroPreviewFailed(false);
      URL.revokeObjectURL(previewUrl);
      setStatusMessage("Youth Portal hero image uploaded successfully.");
      return true;
    } catch (error) {
      URL.revokeObjectURL(previewUrl);
      setHeroImagePreview(heroImageUrl);
      setErrorMessage(error instanceof Error ? error.message : "Failed to upload the hero image.");
      return false;
    } finally {
      setHeroImageBusy(false);
    }
  };

  const handleCropAndUpload = async () => {
    const img = imgRef.current;
    const viewport = viewportRef.current;
    if (!img || !viewport || !cropNaturalSize.width || !cropNaturalSize.height) {
      setErrorMessage("The selected image is still loading. Please try again.");
      return;
    }

    const viewportRect = viewport.getBoundingClientRect();
    const imgRect = img.getBoundingClientRect();
    const scaleX = img.naturalWidth / imgRect.width;
    const scaleY = img.naturalHeight / imgRect.height;
    const sx = Math.max(0, (viewportRect.left - imgRect.left) * scaleX);
    const sy = Math.max(0, (viewportRect.top - imgRect.top) * scaleY);
    const sWidth = Math.min(img.naturalWidth - sx, viewportRect.width * scaleX);
    const sHeight = Math.min(img.naturalHeight - sy, viewportRect.height * scaleY);
    if (sWidth <= 0 || sHeight <= 0) {
      setErrorMessage("The selected image does not cover the crop frame.");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = 1100;
    canvas.height = 1000;
    const context = canvas.getContext("2d");
    if (!context) {
      setErrorMessage("Your browser could not prepare the cropped image.");
      return;
    }
    context.drawImage(
      img,
      sx,
      sy,
      sWidth,
      sHeight,
      0,
      0,
      1100,
      1000,
    );

    const toBlob = (type: string, quality: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    let outputType: "image/webp" | "image/jpeg" = "image/webp";
    let blob = await toBlob(outputType, 0.9);
    if (!blob || blob.type !== outputType) {
      outputType = "image/jpeg";
      blob = await toBlob("image/jpeg", 0.9);
    }
    if (!blob || blob.type !== outputType) {
      setErrorMessage("Your browser could not export the cropped image.");
      return;
    }

    const extension = outputType === "image/webp" ? "webp" : "jpg";
    const croppedFile = new File([blob], `youth-home-hero.${extension}`, {
      type: outputType,
    });
    const uploaded = await uploadHeroImage(croppedFile);
    if (!uploaded) return;
    if (cropImageUrl) URL.revokeObjectURL(cropImageUrl);
    setCropImageUrl(null);
    setCropModalOpen(false);
  };

  const closeCropModal = () => {
    if (heroImageBusy) return;
    if (cropImageUrl) URL.revokeObjectURL(cropImageUrl);
    setCropImageUrl(null);
    setCropModalOpen(false);
    setErrorMessage(null);
  };

  const handleHeroImageReset = async () => {
    if (!heroImageUrl) return;
    setHeroImageBusy(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const response = await fetch("/api/admin/settings/hero-image", {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error || "Failed to reset the hero image.");
      }
      setHeroImageUrl(null);
      setHeroImagePreview(null);
      setHeroPreviewFailed(false);
      setStatusMessage("Youth Portal hero image reset to the default.");
      if (cropImageUrl) URL.revokeObjectURL(cropImageUrl);
      setCropImageUrl(null);
      setCropModalOpen(false);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to reset the hero image.");
    } finally {
      setHeroImageBusy(false);
    }
  };

  const hasUnsavedChanges =
    JSON.stringify(formState) !== JSON.stringify(savedState) ||
    !haveSameEducationLevels(activeSkeapEducationLevels, savedSkeapEducationLevels);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setStatusMessage(null);
    setErrorMessage(null);

    const physicalVerificationDays = Number(formState.waitlistOfferDays);
    if (
      !Number.isInteger(physicalVerificationDays) ||
      physicalVerificationDays < 1 ||
      physicalVerificationDays > 30
    ) {
      setErrorMessage("Physical verification deadline window must be a whole number between 1 and 30 days.");
      return;
    }

    const complianceProbationDays = Number(formState.granteeComplianceProbationDays);
    if (
      !Number.isInteger(complianceProbationDays) ||
      complianceProbationDays < 1 ||
      complianceProbationDays > 365
    ) {
      setErrorMessage("Grantee compliance probation window must be a whole number between 1 and 365 days.");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/admin-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formState,
          activeSkeapEducationLevels,
        }),
      });
      const data = await readSettingsResponse(response);
      if (!response.ok) {
        throw new Error(data.error || "Failed to save settings.");
      }
      const savedEducationLevels = parseSkeapEducationLevelCodes(data.activeSkeapEducationLevels);
      if (!savedEducationLevels?.length) {
        throw new Error("Settings were saved, but the server returned an invalid SKEAP category list.");
      }
      window.dispatchEvent(
        new CustomEvent("admin-profile-updated", {
          detail: { fullName: formState.fullName, email: formState.email },
        })
      );
      setStatusMessage("Your settings are saved and up to date.");
      setActiveSkeapEducationLevels(savedEducationLevels);
      setSavedSkeapEducationLevels(savedEducationLevels);
      const nextState = {
        ...formState,
        waitlistOfferDays: String(data.waitlistOfferDays ?? formState.waitlistOfferDays),
        granteeComplianceProbationDays: String(
          data.granteeComplianceProbationDays ?? formState.granteeComplianceProbationDays,
        ),
        newPassword: "",
        confirmPassword: "",
      };
      setFormState(nextState);
      setSavedState(nextState);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to save settings.");
    } finally {
      setSaving(false);
    }
  };

  const cropScale =
    cropViewportSize.width && cropViewportSize.height &&
    cropNaturalSize.width && cropNaturalSize.height
      ? Math.max(
          cropViewportSize.width / cropNaturalSize.width,
          cropViewportSize.height / cropNaturalSize.height,
        ) * cropZoom
      : 0;
  const cropRenderedWidth = cropNaturalSize.width * cropScale;
  const cropRenderedHeight = cropNaturalSize.height * cropScale;

  return (
    <div className="bg-[#F8FBFF]">
      <main className="mx-auto max-w-5xl px-4 sm:px-6">
        <header className="border-b border-slate-200 py-8">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-[#0F3D5C]">{dateLabel}</p>
          <h1 className="mt-3 text-3xl font-black text-slate-950 sm:text-4xl">SK Official settings</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Manage your profile, security, alerts, and SKEAP cycle settings.
          </p>
        </header>

        {errorMessage ? (
          <p role="alert" className="py-4 text-sm font-medium text-rose-600">{errorMessage}</p>
        ) : statusMessage ? (
          <FloatingFeedback message={statusMessage} type="success" autoDismissMs={3000} onDismiss={() => setStatusMessage(null)} />
        ) : null}

        <form onSubmit={handleSubmit} aria-busy={loading || saving} className="divide-y divide-slate-200">
          <section className="grid grid-cols-1 gap-8 py-8 md:grid-cols-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Admin profile</h2>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                Your official SK contact details for portal access and communications.
              </p>
            </div>
            <div className="flex flex-col gap-5 md:col-span-2">
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700">
                  Full name
                  <input
                    value={formState.fullName}
                    onChange={(event) => handleChange("fullName", event.target.value)}
                    placeholder="Juan Dela Cruz"
                    disabled={loading}
                    className={`${INPUT_CLASSES} disabled:opacity-60`}
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700">
                  Email address
                  <input
                    type="email"
                    value={formState.email}
                    onChange={(event) => handleChange("email", event.target.value)}
                    placeholder="sk.official@barangaypico.gov.ph"
                    disabled={loading}
                    className={`${INPUT_CLASSES} disabled:opacity-60`}
                  />
                </label>
              </div>
            </div>
          </section>

          <section className="grid grid-cols-1 gap-8 py-8 md:grid-cols-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Youth portal hero image</h2>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                Customize the showcase image displayed on the Youth Portal home page (JPG, PNG, or WebP up to 5 MB).
              </p>
            </div>
            <div className="md:col-span-2">
              <div className="flex w-full items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-[#EBF3FA]">
                    <img
                      src={heroPreviewFailed ? "/brgyhall.jpeg" : heroImagePreview || "/brgyhall.jpeg"}
                      alt=""
                      aria-hidden="true"
                      className={
                        heroImageUrl && !heroPreviewFailed
                          ? "h-full w-full object-cover opacity-100"
                          : "h-full w-full object-contain opacity-100 select-none pointer-events-none"
                      }
                      style={
                        heroImageUrl && !heroPreviewFailed
                          ? undefined
                          : {
                              transform: "translateY(-31.5%) scale(2.05)",
                              transformOrigin: "center center",
                            }
                      }
                      onError={(event) => {
                        if (event.currentTarget.src !== `${window.location.origin}/brgyhall.jpeg`) {
                          event.currentTarget.src = "/brgyhall.jpeg";
                          setHeroPreviewFailed(true);
                        }
                      }}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {heroImageUrl && !heroPreviewFailed ? "Custom Hero Photo" : "Default Illustration"}
                      </p>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          heroImageUrl && !heroPreviewFailed
                            ? "bg-emerald-50 text-[#059669]"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {heroImageUrl && !heroPreviewFailed ? "Custom Active" : "Default"}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">Hero showcase • Max 5 MB</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    setCropModalOpen(true);
                  }}
                  className="shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Change Image
                </button>
              </div>
              <input
                ref={heroFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(event) => handleHeroImageSelect(event.target.files?.[0])}
              />
            </div>
          </section>

          <section className="grid grid-cols-1 gap-8 py-8 md:grid-cols-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Security</h2>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                Leave password fields blank to keep your current password.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-3 md:col-span-2">
              <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700">
                Current password
                <input
                  type="password"
                  value={formState.currentPassword}
                  onChange={(event) => handleChange("currentPassword", event.target.value)}
                  disabled={loading}
                  className={`${INPUT_CLASSES} disabled:opacity-60`}
                />
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700">
                New password
                <input
                  type="password"
                  value={formState.newPassword}
                  onChange={(event) => handleChange("newPassword", event.target.value)}
                  disabled={loading}
                  className={`${INPUT_CLASSES} disabled:opacity-60`}
                />
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700">
                Confirm password
                <input
                  type="password"
                  value={formState.confirmPassword}
                  onChange={(event) => handleChange("confirmPassword", event.target.value)}
                  disabled={loading}
                  className={`${INPUT_CLASSES} disabled:opacity-60`}
                />
              </label>
            </div>
          </section>

          <section className="grid grid-cols-1 gap-8 py-8 md:grid-cols-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Essential alerts</h2>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                Choose which important updates you receive.
              </p>
            </div>
            <div className="flex flex-col gap-3 md:col-span-2">
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:bg-slate-50">
                <span className="text-sm font-medium text-slate-700">New inquiry notifications</span>
                <span className="relative inline-flex shrink-0 items-center">
                  <input
                    type="checkbox"
                    checked={formState.inquiryAlerts}
                    onChange={(event) => handleChange("inquiryAlerts", event.target.checked)}
                    disabled={loading}
                    className="peer sr-only"
                  />
                  <span aria-hidden="true" className="h-6 w-11 rounded-full bg-slate-200 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:border after:border-slate-300 after:bg-white after:transition-transform peer-checked:bg-cyan-600 peer-checked:after:translate-x-5 peer-checked:after:border-white peer-focus-visible:outline-none peer-focus-visible:ring-4 peer-focus-visible:ring-cyan-100 peer-disabled:opacity-50" />
                </span>
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:bg-slate-50">
                <span className="text-sm font-medium text-slate-700">Pending submission notifications</span>
                <span className="relative inline-flex shrink-0 items-center">
                  <input
                    type="checkbox"
                    checked={formState.submissionAlerts}
                    onChange={(event) => handleChange("submissionAlerts", event.target.checked)}
                    disabled={loading}
                    className="peer sr-only"
                  />
                  <span aria-hidden="true" className="h-6 w-11 rounded-full bg-slate-200 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:border after:border-slate-300 after:bg-white after:transition-transform peer-checked:bg-cyan-600 peer-checked:after:translate-x-5 peer-checked:after:border-white peer-focus-visible:outline-none peer-focus-visible:ring-4 peer-focus-visible:ring-cyan-100 peer-disabled:opacity-50" />
                </span>
              </label>
            </div>
          </section>

          <section className="grid grid-cols-1 gap-8 py-8 md:grid-cols-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Reminder settings</h2>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                Configure active-term reminders, physical document cross-matching, and the compliance probation period before scholarship removal.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-5 md:col-span-2">
              <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700">
                Term requirement reminder offsets
                <input
                  value={formState.skeapReminderOffsets}
                  onChange={(event) => handleChange("skeapReminderOffsets", event.target.value)}
                  placeholder="7, 3, 1"
                  disabled={loading}
                  className={`${INPUT_CLASSES} disabled:opacity-60`}
                />
                <span className="text-xs font-normal text-slate-500">
                  Days before the active Academic Term requirement submission deadline to remind scholars to upload their documents, separated by commas (e.g., 7, 1).
                </span>
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700">
                Physical verification deadline window
                <input
                  type="number"
                  min={1}
                  max={30}
                  step={1}
                  required
                  value={formState.waitlistOfferDays}
                  onChange={(event) => handleChange("waitlistOfferDays", event.target.value)}
                  disabled={loading}
                  className={`${INPUT_CLASSES} disabled:opacity-60`}
                />
                <span className="text-xs font-normal text-slate-500">
                  Number of days given to pre-qualified or waitlisted applicants to present original / CTC documents at Barangay Pico Hall (closes at 5:00 PM Philippine time; default: 7 days).
                </span>
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700">
                Grantee compliance probation window
                <input
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  required
                  value={formState.granteeComplianceProbationDays}
                  onChange={(event) => handleChange("granteeComplianceProbationDays", event.target.value)}
                  disabled={loading}
                  className={`${INPUT_CLASSES} disabled:opacity-60`}
                />
                <span className="text-xs font-normal text-slate-500">
                  Number of days given to non-compliant grantees to submit missing requirements before removal from the SKEAP scholarship program (default: 30 days).
                </span>
              </label>
            </div>
          </section>

          <SkeapEducationLevelsSettings
            activeLevels={activeSkeapEducationLevels}
            onToggle={handleEducationLevelToggle}
            disabled={loading || saving}
          />

          <footer className="sticky bottom-0 z-10 -mx-4 mt-8 border-t border-slate-200 bg-slate-50/90 px-4 py-4 backdrop-blur-md sm:-mx-6 sm:px-6">
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
              <span className="text-sm text-slate-500" aria-live="polite">
                {loading ? "Loading settings..." : saving ? "Saving changes..." : hasUnsavedChanges ? "Unsaved changes" : "All changes saved"}
              </span>
              <button
                type="submit"
                disabled={saving || loading || !hasUnsavedChanges}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-6 py-2.5 text-sm font-bold text-white shadow-md transition-colors hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-cyan-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                {saving ? "Saving..." : "Save settings"}
              </button>
            </div>
          </footer>
        </form>

        {cropModalOpen ? (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) closeCropModal();
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="hero-modal-title"
              className="my-auto w-full max-w-xl rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
            >
              <header className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <h2 id="hero-modal-title" className="text-lg font-bold text-slate-900">
                    Youth Portal Hero Image
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Preview the current image or choose and frame a new photo.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeCropModal}
                  disabled={heroImageBusy}
                  aria-label="Close crop dialog"
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </header>

              {cropImageUrl ? (
                <div>
                  <div
                    ref={viewportRef}
                    className="relative mx-auto aspect-[11/10] w-full max-w-[300px] select-none touch-none cursor-grab active:cursor-grabbing overflow-hidden rounded-2xl border border-slate-300 bg-slate-900"
                    onPointerDown={(event) => {
                      if (!cropNaturalSize.width || heroImageBusy) return;
                      event.currentTarget.setPointerCapture(event.pointerId);
                      cropDragRef.current = {
                        pointerId: event.pointerId,
                        startX: event.clientX,
                        startY: event.clientY,
                        offsetX: cropOffset.x,
                        offsetY: cropOffset.y,
                      };
                    }}
                    onPointerMove={(event) => {
                      const drag = cropDragRef.current;
                      if (!drag || drag.pointerId !== event.pointerId) return;
                      setCropOffset(
                        clampCropOffset(
                          drag.offsetX + event.clientX - drag.startX,
                          drag.offsetY + event.clientY - drag.startY,
                        ),
                      );
                    }}
                    onPointerUp={(event) => {
                      if (cropDragRef.current?.pointerId === event.pointerId) {
                        cropDragRef.current = null;
                      }
                    }}
                    onPointerCancel={() => {
                      cropDragRef.current = null;
                    }}
                  >
                    <img
                      ref={imgRef}
                      src={cropImageUrl}
                      alt="Selected hero image crop"
                      draggable={false}
                      onLoad={(event) => {
                        setCropNaturalSize({
                          width: event.currentTarget.naturalWidth,
                          height: event.currentTarget.naturalHeight,
                        });
                        setCropOffset({ x: 0, y: 0 });
                      }}
                      className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
                      style={{
                        width: cropRenderedWidth,
                        height: cropRenderedHeight,
                        transform: `translate(calc(-50% + ${cropOffset.x}px), calc(-50% + ${cropOffset.y}px))`,
                      }}
                    />
                    <div className="pointer-events-none absolute right-3 top-3 flex h-[23%] w-[28%] items-start justify-end rounded-lg border border-dashed border-white/60 bg-slate-950/10 p-1.5">
                      <span className="rounded bg-slate-950/50 px-1.5 py-0.5 text-[10px] font-medium text-white">
                        Badge overlay zone
                      </span>
                    </div>
                    <div className="pointer-events-none absolute bottom-3 left-3 flex h-[23%] w-[32%] items-end justify-start rounded-lg border border-dashed border-white/60 bg-slate-950/10 p-1.5">
                      <span className="rounded bg-slate-950/50 px-1.5 py-0.5 text-[10px] font-medium text-white">
                        Badge overlay zone
                      </span>
                    </div>
                  </div>
                  <div className="mt-3 space-y-3">
                    <div className="flex w-full items-center gap-3">
                      <label htmlFor="hero-image-zoom" className="text-xs font-medium text-slate-600">
                        Zoom
                      </label>
                      <input
                        id="hero-image-zoom"
                        type="range"
                        min={1}
                        max={2.5}
                        step={0.05}
                        value={cropZoom}
                        onChange={(event) => {
                          const zoom = Number(event.target.value);
                          setCropZoom(zoom);
                          setCropOffset((offset) => clampCropOffset(offset.x, offset.y, zoom));
                        }}
                        disabled={heroImageBusy || !cropNaturalSize.width}
                        className="min-w-0 flex-1 cursor-pointer accent-[#0D4F6B]"
                      />
                      <span className="w-10 text-right text-xs font-medium tabular-nums text-slate-600">
                        {cropZoom.toFixed(2)}x
                      </span>
                    </div>
                    <div className="flex items-center justify-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => heroFileInputRef.current?.click()}
                        disabled={heroImageBusy}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-2xs transition-all duration-150 hover:border-[#0D4F6B]/40 hover:bg-[#0D4F6B]/[0.05] hover:text-[#0D4F6B] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        Choose Different Photo
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCropZoom(1);
                          setCropOffset({ x: 0, y: 0 });
                        }}
                        disabled={heroImageBusy}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-2xs transition-all duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Reset framing
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center">
                  <div className="mx-auto aspect-[11/10] w-full max-w-[300px] overflow-hidden rounded-2xl border border-slate-200 bg-[#EBF3FA]">
                    <img
                      src={heroPreviewFailed ? "/brgyhall.jpeg" : heroImagePreview || "/brgyhall.jpeg"}
                      alt="Current Youth Portal hero image"
                      className={
                        heroImageUrl && !heroPreviewFailed
                          ? "h-full w-full object-cover opacity-100"
                          : "h-full w-full object-contain opacity-100 select-none pointer-events-none"
                      }
                      style={
                        heroImageUrl && !heroPreviewFailed
                          ? undefined
                          : {
                              transform: "translateY(-31.5%) scale(2.05)",
                              transformOrigin: "center center",
                            }
                      }
                      onError={(event) => {
                        if (event.currentTarget.src !== `${window.location.origin}/brgyhall.jpeg`) {
                          event.currentTarget.src = "/brgyhall.jpeg";
                          setHeroPreviewFailed(true);
                        }
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => heroFileInputRef.current?.click()}
                    disabled={heroImageBusy}
                    className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#0D4F6B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0A3D54] disabled:opacity-50"
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    Choose New Photo
                  </button>
                </div>
              )}

              {errorMessage ? (
                <p role="alert" className="mt-3 text-sm font-medium text-rose-600">
                  {errorMessage}
                </p>
              ) : null}

              <footer className="mt-6 flex items-center justify-between gap-4 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={handleHeroImageReset}
                  disabled={heroImageBusy || !heroImageUrl}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Reset to Default
                </button>
                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={closeCropModal}
                    disabled={heroImageBusy}
                    className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleCropAndUpload}
                    disabled={heroImageBusy || !cropImageUrl || !cropNaturalSize.width}
                    className="rounded-lg bg-[#0D4F6B] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0A3D54] disabled:cursor-wait disabled:opacity-60"
                  >
                    {heroImageBusy ? "Uploading..." : "Save & Apply"}
                  </button>
                </div>
              </footer>
            </section>
          </div>
        ) : null}
      </main>
    </div>
  );
}
