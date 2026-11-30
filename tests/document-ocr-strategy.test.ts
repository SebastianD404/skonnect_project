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
    expect(getCompactIdErrorMessage("front-id", "UNRECOGNIZED_DOCUMENT")).toBe(
      "Upload the front side of a valid ID.",
    );
    expect(getCompactIdErrorMessage("back-id", "WRONG_DOCUMENT_SIDE")).toBe(
      "Upload the back side of a valid ID.",
    );
    expect(getCompactIdErrorMessage("front-id", "SCANNER_UNAVAILABLE")).toBe(
      "Upload the front side of a valid ID.",
    );
    expect(getCompactIdErrorMessage("validIdFront", "LOW_CONFIDENCE")).toBe(
      "Upload the front side of a valid ID.",
    );
  });
});
