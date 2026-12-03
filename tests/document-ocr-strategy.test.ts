import { describe, expect, it } from "vitest";
import {
  evaluateDocumentOcr,
  getCompactIdErrorMessage,
} from "@/app/components/DocumentOCRValidationExample";

describe("document OCR strategies", () => {
  it("accepts files for fields that do not require OCR", () => {
    expect(evaluateDocumentOcr("none", "any content")).toEqual({ isValid: true, error: null });
  });

  it("requires the full residency OCR validator to approve the document", () => {
    expect(evaluateDocumentOcr("residency", "Resident of PICO", false)).toEqual({
      isValid: false,
      error: "Upload a Barangay Pico Certificate of Residency.",
    });
    expect(
      evaluateDocumentOcr(
        "residency",
        "Certificate of Residency, Barangay Pico, La Trinidad. Maria Santos is resident for 6 months.",
        true,
      ),
    ).toEqual({ isValid: true, error: null });
  });

  it("checks birth certificate keywords case-insensitively", () => {
    expect(evaluateDocumentOcr("birth-certificate", "PSA Certificate of Live Birth")).toEqual({
      isValid: true,
      error: null,
    });
    expect(evaluateDocumentOcr("birth-certificate", "Certificate of Live Record")).toEqual({
      isValid: false,
      error: "Upload a valid Birth Certificate.",
    });
  });

  it("uses the requested feedback for rejected compact ID uploads", () => {
    const messages = [
      getCompactIdErrorMessage("front-id", "UNRECOGNIZED_DOCUMENT"),
      getCompactIdErrorMessage("back-id", "UNRECOGNIZED_DOCUMENT"),
      getCompactIdErrorMessage("front-id", "SCANNER_UNAVAILABLE"),
      getCompactIdErrorMessage("validIdFront", "LOW_CONFIDENCE"),
      getCompactIdErrorMessage("validIdBack", "FRONT_IMAGE_ON_BACK"),
      getCompactIdErrorMessage("validIdFront", "BACK_IMAGE_IN_FRONT"),
      getCompactIdErrorMessage("validIdBack", "BIRTHDATE_MISMATCH"),
      getCompactIdErrorMessage("validIdFront", "NAME_MISMATCH"),
    ];
    expect(messages.every((message) => message.length <= 38)).toBe(true);

    expect(getCompactIdErrorMessage("front-id", "UNRECOGNIZED_DOCUMENT")).toBe(
      "Please upload a valid Front ID only.",
    );
    expect(getCompactIdErrorMessage("back-id", "UNRECOGNIZED_DOCUMENT")).toBe(
      "Please upload a valid Back ID only.",
    );
    expect(getCompactIdErrorMessage("front-id", "SCANNER_UNAVAILABLE")).toBe(
      "Couldn't scan ID. Try again.",
    );
    expect(getCompactIdErrorMessage("validIdFront", "LOW_CONFIDENCE")).toBe(
      "Image too blurry. Retake photo.",
    );
    expect(getCompactIdErrorMessage("validIdBack", "FRONT_IMAGE_ON_BACK")).toBe(
      "Front ID detected. Upload Back ID.",
    );
    expect(getCompactIdErrorMessage("validIdFront", "BACK_IMAGE_IN_FRONT")).toBe(
      "Back ID detected. Upload Front ID.",
    );
    expect(getCompactIdErrorMessage("validIdBack", "BIRTHDATE_MISMATCH")).toBe(
      "Birthdate doesn't match form.",
    );
    expect(getCompactIdErrorMessage("validIdFront", "NAME_MISMATCH")).toBe(
      "Details don't match form.",
    );
  });
});
