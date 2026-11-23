// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DocumentUploadCard } from "@/app/components/DocumentOCRValidationExample";
import { scanDocument } from "@/lib/ocrValidation";

vi.mock("@/lib/ocrValidation", () => ({
  scanDocument: vi.fn(),
}));

describe("document upload feedback", () => {
  it("shows concise residency feedback from OCR validation", async () => {
    const message = "Upload a Barangay Pico Certificate of Residency.";
    vi.mocked(scanDocument).mockResolvedValue({
      success: false,
      status: "error",
      badgeText: "Residency Duration Too Short",
      message,
      isValid: false,
      matchedKeywords: [],
      text: "Certificate of Residency: 5 months",
      errorCode: "RESIDENCY_TOO_SHORT",
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:residency-certificate"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });

    const onOcrStateChange = vi.fn();
    const { container } = render(
      <DocumentUploadCard
        title="Certificate of Residency"
        acceptedFormats="JPG, PNG, WebP"
        accept="image/jpeg,image/png,image/webp"
        maxSize={10 * 1024 * 1024}
        ocrStrategy="residency"
        onUpload={vi.fn()}
        onOcrStateChange={onOcrStateChange}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("Residency certificate upload input not found");

    fireEvent.change(input, {
      target: {
        files: [new File(["certificate"], "residency.png", { type: "image/png" })],
      },
    });

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(message);
      expect(onOcrStateChange).toHaveBeenCalledWith(
        expect.objectContaining({ status: "error", errorCode: "RESIDENCY_TOO_SHORT", message }),
      );
    });
  });

  it("keeps a successful ID OCR scan in the For Verification state", async () => {
    vi.mocked(scanDocument).mockResolvedValue({
      success: true,
      status: "success",
      badgeText: "Verified",
      message: "ID text verified.",
      isValid: true,
      matchedKeywords: ["Identification"],
      text: "REPUBLIC OF THE PHILIPPINES IDENTIFICATION CARD MARIA SANTOS",
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:valid-id"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });

    const file = new File(["id"], "id-front.png", { type: "image/png" });
    const onOcrStateChange = vi.fn();
    const { container } = render(
      <DocumentUploadCard
        title="Front"
        acceptedFormats="JPG, PNG, WebP"
        accept="image/jpeg,image/png,image/webp"
        maxSize={10 * 1024 * 1024}
        ocrStrategy="validIdFront"
        compact
        onUpload={vi.fn()}
        onOcrStateChange={onOcrStateChange}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("ID upload input not found");

    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(scanDocument).toHaveBeenCalledWith(file, "validIdFront", expect.any(Object));
      expect(screen.getByText("For Verification")).toBeTruthy();
      expect(onOcrStateChange).toHaveBeenCalledWith(
        expect.objectContaining({ status: "success", badgeText: "For Verification" }),
      );
    });
    expect(screen.queryByText("Verified")).toBeNull();
    expect(container.firstElementChild?.className).toContain("border border-slate-200");
    expect(container.firstElementChild?.className).not.toContain("border-dashed");
  });

  it("does not mark an unreadable ID as For Verification", async () => {
    vi.mocked(scanDocument).mockResolvedValue({
      success: false,
      status: "needs_review",
      badgeText: "For Verification",
      message: "This image will be checked by an SK Admin because its text could not be verified automatically.",
      isValid: false,
      matchedKeywords: [],
      text: "",
      errorCode: "LOW_CONFIDENCE",
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:unreadable-id"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });

    const onVerificationStateChange = vi.fn();
    const { container } = render(
      <DocumentUploadCard
        title="Front"
        acceptedFormats="JPG, PNG, WebP"
        accept="image/jpeg,image/png,image/webp"
        maxSize={10 * 1024 * 1024}
        ocrStrategy="validIdFront"
        compact
        onUpload={vi.fn()}
        onVerificationStateChange={onVerificationStateChange}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("ID upload input not found");

    fireEvent.change(input, {
      target: { files: [new File(["id"], "unreadable.png", { type: "image/png" })] },
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Upload the front side of a valid ID.",
    );
    expect(screen.getByText("Invalid Document")).toBeTruthy();
    expect(screen.queryByText("For Verification")).toBeNull();
    expect(onVerificationStateChange).toHaveBeenLastCalledWith({
      status: "error",
      errorMessage: "Upload the front side of a valid ID.",
    });
  });

  it("shows a concise inline error when ID verification throws", async () => {
    vi.mocked(scanDocument).mockRejectedValue(new Error("Scanner unavailable"));
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:scanner-error-id"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });

    const { container } = render(
      <DocumentUploadCard
        title="Front"
        acceptedFormats="JPG, PNG, WebP"
        accept="image/jpeg,image/png,image/webp"
        maxSize={10 * 1024 * 1024}
        ocrStrategy="validIdFront"
        compact
        onUpload={vi.fn()}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("ID upload input not found");

    fireEvent.change(input, {
      target: { files: [new File(["id"], "scanner-error.png", { type: "image/png" })] },
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not verify ID. Please try again.",
    );
    expect(screen.getByText("Invalid Document")).toBeTruthy();
  });

  it("shows scanning feedback until OCR finishes", async () => {
    let finishScan!: (value: Awaited<ReturnType<typeof scanDocument>>) => void;
    vi.mocked(scanDocument).mockReturnValue(
      new Promise((resolve) => {
        finishScan = resolve;
      }),
    );
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:scanning-id"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });

    const onVerificationStateChange = vi.fn();
    const { container } = render(
      <DocumentUploadCard
        title="Front"
        acceptedFormats="JPG, PNG, WebP"
        accept="image/jpeg,image/png,image/webp"
        maxSize={10 * 1024 * 1024}
        ocrStrategy="validIdFront"
        compact
        onUpload={vi.fn()}
        onVerificationStateChange={onVerificationStateChange}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("ID upload input not found");

    fireEvent.change(input, {
      target: { files: [new File(["id"], "scanning.png", { type: "image/png" })] },
    });

    expect(screen.getByRole("status")).toHaveTextContent("Scanning document...");
    expect(screen.queryByText("For Verification")).toBeNull();
    expect(onVerificationStateChange).toHaveBeenLastCalledWith({
      status: "scanning",
      errorMessage: null,
    });

    finishScan({
      success: true,
      status: "success",
      badgeText: "Verified",
      message: "ID text verified.",
      isValid: true,
      matchedKeywords: ["Identification"],
      text: "REPUBLIC OF THE PHILIPPINES IDENTIFICATION CARD MARIA SANTOS",
    });
    await waitFor(() => expect(screen.getByText("For Verification")).toBeTruthy());
  });
});
