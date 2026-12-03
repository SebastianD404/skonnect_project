// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DocumentUploadCard } from "@/app/components/DocumentOCRValidationExample";
import { scanDocument } from "@/lib/ocrValidation";

vi.mock("@/lib/ocrValidation", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/ocrValidation")>(),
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
      text: "CERTIFICATE OF RESIDENCY. Barangay Pico, La Trinidad. Maria Santos is a resident for 5 months.",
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

  it("uses the manual-verification badge and helper only on the third failed upload", async () => {
    const onFailedOcrAttempt = vi.fn(() => 3);
    vi.mocked(scanDocument).mockResolvedValue({
      success: false,
      status: "error",
      badgeText: "Unrecognized Document",
      message: "Upload a Barangay Pico Certificate of Residency.",
      isValid: false,
      matchedKeywords: [],
      text: "Easage Pass Grade First Semester",
      errorCode: "UNRECOGNIZED_DOCUMENT",
      reason: "INVALID_DOCUMENT",
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:grade-sheet"),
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
        attemptCount={2}
        onFailedOcrAttempt={onFailedOcrAttempt}
        onUpload={vi.fn()}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("Residency certificate upload input not found");

    fireEvent.change(input, {
      target: { files: [new File(["grade sheet"], "grades.png", { type: "image/png" })] },
    });

    expect(await screen.findByText("For Manual Verification")).toBeTruthy();
    expect(screen.getByText("Saved for manual SK review.")).toBeTruthy();
    expect(screen.queryByText("For Verification")).toBeNull();
    expect(screen.queryByText("Attempt 3 of 3")).toBeNull();
    expect(onFailedOcrAttempt).toHaveBeenCalledWith("INVALID_DOCUMENT");
  });

  it("uses calm full-width fallback copy instead of the Birth Certificate error", async () => {
    vi.mocked(scanDocument).mockResolvedValue({
      success: false,
      status: "error",
      badgeText: "Unrecognized Document",
      message: "Upload a valid Birth Certificate.",
      isValid: false,
      matchedKeywords: [],
      text: "Easage Pass Grade First Semester",
      errorCode: "UNRECOGNIZED_DOCUMENT",
      reason: "INVALID_DOCUMENT",
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:birth-certificate-fallback"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });

    const { container } = render(
      <DocumentUploadCard
        title="Birth Certificate"
        acceptedFormats="PDF, JPG, PNG"
        accept="application/pdf,image/jpeg,image/png"
        maxSize={10 * 1024 * 1024}
        ocrStrategy="birth-certificate"
        attemptCount={2}
        onFailedOcrAttempt={() => 3}
        onUpload={vi.fn()}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("Birth Certificate upload input not found");

    fireEvent.change(input, {
      target: { files: [new File(["grade sheet"], "grades.png", { type: "image/png" })] },
    });

    expect(await screen.findByText("Manual Review")).toBeTruthy();
    expect(
      screen.getByText("Couldn't auto-verify, but you can still submit for SK review."),
    ).toBeTruthy();
    expect(screen.queryByText("Upload a valid Birth Certificate.")).toBeNull();
  });

  it("clears Manual Review when a new Birth Certificate upload passes OCR", async () => {
    vi.mocked(scanDocument)
      .mockResolvedValueOnce({
        success: false,
        status: "error",
        badgeText: "Unrecognized Document",
        message: "Upload a valid Birth Certificate.",
        isValid: false,
        matchedKeywords: [],
        text: "Easage Pass Grade First Semester",
        errorCode: "UNRECOGNIZED_DOCUMENT",
        reason: "INVALID_DOCUMENT",
      })
      .mockResolvedValueOnce({
        success: true,
        status: "success",
        badgeText: "Verified",
        message: "Birth Certificate text verified.",
        isValid: true,
        matchedKeywords: ["Certificate of Live Birth"],
        text: "Certificate of Live Birth. Maria Santos.",
      });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:birth-certificate-retry"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });

    const onOcrPass = vi.fn();
    const { container } = render(
      <DocumentUploadCard
        title="Birth Certificate"
        acceptedFormats="PDF, JPG, PNG"
        accept="application/pdf,image/jpeg,image/png"
        maxSize={10 * 1024 * 1024}
        ocrStrategy="birth-certificate"
        attemptCount={2}
        firstName="Maria"
        lastName="Santos"
        onFailedOcrAttempt={() => 3}
        onOcrPass={onOcrPass}
        onUpload={vi.fn()}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("Birth Certificate upload input not found");

    fireEvent.change(input, {
      target: { files: [new File(["grade sheet"], "grades.png", { type: "image/png" })] },
    });
    expect(await screen.findByText("Manual Review")).toBeTruthy();

    fireEvent.change(input, {
      target: { files: [new File(["birth certificate"], "birth.png", { type: "image/png" })] },
    });

    expect(await screen.findByText("For Verification")).toBeTruthy();
    expect(screen.queryByText("Manual Review")).toBeNull();
    expect(screen.queryByText("Upload a valid Birth Certificate.")).toBeNull();
    expect(onOcrPass).toHaveBeenCalledOnce();
  });

  it("keeps an invalid grade sheet rejected after applicant-name edits", async () => {
    vi.mocked(scanDocument).mockResolvedValue({
      success: false,
      status: "error",
      badgeText: "Unrecognized Document",
      message: "Upload a Barangay Pico Certificate of Residency.",
      isValid: false,
      matchedKeywords: [],
      text: "Easage Pass Grade First Semester",
      errorCode: "UNRECOGNIZED_DOCUMENT",
      reason: "INVALID_DOCUMENT",
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:grade-sheet-revalidation"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });

    const props = {
      title: "Certificate of Residency",
      acceptedFormats: "JPG, PNG, WebP",
      accept: "image/jpeg,image/png,image/webp",
      maxSize: 10 * 1024 * 1024,
      ocrStrategy: "residency" as const,
      onUpload: vi.fn(),
    };
    const { container, rerender } = render(<DocumentUploadCard {...props} />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("Residency certificate upload input not found");

    fireEvent.change(input, {
      target: { files: [new File(["grade sheet"], "grades.png", { type: "image/png" })] },
    });

    expect(await screen.findByText("Invalid Document")).toBeTruthy();
    rerender(<DocumentUploadCard {...props} firstName="Maria" lastName="Santos" />);

    expect(screen.getByText("Invalid Document")).toBeTruthy();
    expect(screen.queryByText("For Verification")).toBeNull();
    expect(screen.queryByText("Manual Review")).toBeNull();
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
      expect(screen.queryByText("Verified")).toBeNull();
      expect(onOcrStateChange).toHaveBeenCalledWith(
        expect.objectContaining({ status: "success", badgeText: "For Verification" }),
      );
    });
    expect(container.firstElementChild?.className).toContain("border border-slate-200");
    expect(container.firstElementChild?.className).not.toContain("border-dashed");
  });

  it("passes the applicant birthdate and front ID into back-side OCR validation", async () => {
    vi.mocked(scanDocument).mockResolvedValue({
      success: true,
      status: "success",
      badgeText: "Verified",
      message: "ID back verified.",
      isValid: true,
      matchedKeywords: ["signature"],
      text: "SIGNATURE. PROPERTY OF THE BEARER.",
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:back-id"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });

    const file = new File(["back"], "id-back.png", { type: "image/png" });
    const frontFile = new File(["front"], "id-front.png", { type: "image/png" });
    const { container } = render(
      <DocumentUploadCard
        title="Back"
        acceptedFormats="JPG, PNG, WebP"
        accept="image/jpeg,image/png,image/webp"
        maxSize={10 * 1024 * 1024}
        ocrStrategy="validIdBack"
        onUpload={vi.fn()}
        firstName="Maria"
        lastName="Santos"
        profileBirthDate="2005-01-15"
        profileAddress="La Trinidad, Benguet"
        frontFile={frontFile}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("Back ID upload input not found");

    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(scanDocument).toHaveBeenCalledWith(
        file,
        "validIdBack",
        expect.objectContaining({
          firstName: "Maria",
          lastName: "Santos",
          profileBirthDate: "2005-01-15",
          profileAddress: "La Trinidad, Benguet",
          frontImageFile: frontFile,
        }),
      );
    });
  });

  it("uses the same For Verification badge for a passing Back ID", async () => {
    vi.mocked(scanDocument).mockResolvedValue({
      success: true,
      status: "success",
      badgeText: "Verified",
      message: "ID back verified.",
      isValid: true,
      matchedKeywords: ["signature", "property of"],
      text: "SIGNATURE. PROPERTY OF THE BEARER.",
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:back-id-verified"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });

    const { container } = render(
      <DocumentUploadCard
        title="Back"
        acceptedFormats="JPG, PNG, WebP"
        accept="image/jpeg,image/png,image/webp"
        maxSize={10 * 1024 * 1024}
        ocrStrategy="validIdBack"
        onUpload={vi.fn()}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("Back ID upload input not found");

    fireEvent.change(input, {
      target: { files: [new File(["back"], "id-back.png", { type: "image/png" })] },
    });

    await waitFor(() => {
      expect(screen.getByText("For Verification")).toBeTruthy();
      expect(screen.queryByText("Verified")).toBeNull();
    });
    expect(container.querySelector(".lucide-clock-3")).toBeTruthy();
  });

  it("shows ID validation feedback below both compact ID previews", async () => {
    vi.mocked(scanDocument)
      .mockResolvedValueOnce({
        success: false,
        status: "error",
        badgeText: "Invalid Document",
        message: "Please upload a valid Front ID only.",
        isValid: false,
        matchedKeywords: [],
        text: "Easage Pass Grade First Semester",
        errorCode: "UNRECOGNIZED_DOCUMENT",
        reason: "INVALID_DOCUMENT",
      })
      .mockResolvedValueOnce({
        success: false,
        status: "error",
        badgeText: "Invalid Document",
        message: "Please upload a valid Back ID only.",
        isValid: false,
        matchedKeywords: [],
        text: "Easage Pass Grade First Semester",
        errorCode: "UNRECOGNIZED_DOCUMENT",
        reason: "INVALID_DOCUMENT",
      });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:invalid-id-side"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });

    const cardProps = {
      acceptedFormats: "JPG, PNG, WebP",
      accept: "image/jpeg,image/png,image/webp",
      maxSize: 10 * 1024 * 1024,
      compact: true,
      onUpload: vi.fn(),
    };
    const { container } = render(
      <>
        <DocumentUploadCard {...cardProps} title="Front" ocrStrategy="validIdFront" />
        <DocumentUploadCard {...cardProps} title="Back" ocrStrategy="validIdBack" />
      </>,
    );
    const inputs = container.querySelectorAll<HTMLInputElement>('input[type="file"]');
    const file = new File(["grade sheet"], "grades.png", { type: "image/png" });
    fireEvent.change(inputs[0], { target: { files: [file] } });
    fireEvent.change(inputs[1], { target: { files: [file] } });

    const frontMessage = await screen.findByText("Please upload a valid Front ID only.");
    const backMessage = await screen.findByText("Please upload a valid Back ID only.");
    expect(frontMessage.className).toContain("line-clamp-2");
    expect(frontMessage.className).toContain("text-xs");
    expect(frontMessage.className).toContain("px-3");
    expect(frontMessage.className).not.toContain("truncate");
    expect(backMessage.className).toContain("line-clamp-2");
    expect(backMessage.className).toContain("text-xs");
    expect(backMessage.className).toContain("px-3");
    expect(backMessage.className).not.toContain("truncate");
    expect(screen.getByRole("button", { name: /Preview Back:/ })).toBeTruthy();
    expect(container.querySelectorAll(".h-32.min-h-32")).toHaveLength(2);
  });

  it("shows concise duplicate-ID feedback on the compact front card", async () => {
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
      value: vi.fn(() => "blob:duplicate-id"),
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
        verificationError="This ID was already used."
        verificationErrorBadge="Duplicate ID"
        onUpload={vi.fn()}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("ID upload input not found");

    fireEvent.change(input, {
      target: { files: [new File(["ID"], "duplicate-id.png", { type: "image/png" })] },
    });

    const helperText = await screen.findByRole("alert");
    expect(screen.getByText("Duplicate ID")).toBeTruthy();
    expect(helperText.textContent).toBe("This ID was already used.");
    expect(helperText.className).toContain("line-clamp-2");
    expect(helperText.className).not.toContain("truncate");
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
      "Image too blurry. Retake photo.",
    );
    expect(screen.getByText("Unreadable File")).toBeTruthy();
    expect(screen.queryByText("For Verification")).toBeNull();
    expect(onVerificationStateChange).toHaveBeenLastCalledWith(expect.objectContaining({
      status: "error",
      errorMessage: "Image too blurry. Retake photo.",
      reason: "UNREADABLE",
    }));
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
      "Couldn't scan ID. Try again.",
    );
    expect(screen.getByText("Unreadable File")).toBeTruthy();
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
    await waitFor(() => {
      expect(screen.getByText("For Verification")).toBeTruthy();
      expect(screen.queryByText("Verified")).toBeNull();
    });
  });
});
