import { describe, expect, it } from "vitest";
import {
  analyzeGradeReportText,
  hasBackIdVerificationEvidence,
  normalizeOcrText,
  normalizeRecognizedText,
  scanDocument,
  validateRecognizedText,
} from "@/lib/ocrValidation";
import {
  isKKProfilingManualReview,
  KK_PROFILING_MANUAL_REVIEW_NOTE,
} from "@/lib/kk-profiling-review";

const validResidencyCertificate = (duration: string) =>
  `CERTIFICATE OF RESIDENCY. Barangay Pico, La Trinidad. Maria Santos has lived here for ${duration}.`;

describe("browser OCR document validation", () => {
  it("returns non-blocking grade scale, GWA, and failing-grade diagnostics", () => {
    const result = analyzeGradeReportText(
      "Course Units Final Grade\nGE 101 Communication Skills 3.00 74\nIT-202 Network Systems 3.00 88",
    );

    expect(result).toMatchObject({
      detectedScale: "PERCENTAGE_100",
      estimatedGwa: 81,
      gwaCheckStatus: "MEETS_REQUIREMENT",
      meetsGwaRequirement: true,
      hasPossibleFailingGrade: true,
      flaggedSubjects: ["GE 101 Communication Skills: 74"],
      flaggedGrades: ["GE 101 Communication Skills: 74"],
      possibleFailingGradeMessage:
        "Possible failing grade detected. An SK Admin will verify your official grade report.",
    });
  });

  it("recognizes a readable front ID and checks its name", () => {
    const result = validateRecognizedText(
      "front_id",
      "REPUBLIC OF THE PHILIPPINES IDENTITY CARD NAME MARIA SANTOS STUDENT",
      { firstName: "Maria", lastName: "Santos" },
    );

    expect(result.status).toBe("success");
    expect(result.isValid).toBe(true);
    expect(result.nameMatched).toBe(true);
  });

  it("normalizes letter-spaced OCR text before matching ID keywords", () => {
    expect(normalizeOcrText("BENGUET STATE COLLEGE S T U D E N T I D NO.")).toBe(
      "BENGUET STATE COLLEGE STUDENT ID NO.",
    );
    const result = validateRecognizedText(
      "front_id",
      "BENGUET STATE COLLEGE S T U D E N T I D NO. B R I A N O. C O N N E R",
      { firstName: "Brian", lastName: "Conner" },
    );

    expect(result.status).toBe("success");
    expect(result.nameMatched).toBe(true);
    expect(result.matchedKeywords).toContain("Student ID");
  });

  it("rejects unreadable or unrelated ID text instead of accepting it for verification", () => {
    const result = validateRecognizedText("front_id", "ID");
    const unrelated = validateRecognizedText(
      "front_id",
      "A menu of daily specials, soups, sandwiches and desserts.",
    );

    expect(result.status).toBe("UNREADABLE");
    expect(result.errorCode).toBe("LOW_CONFIDENCE");
    expect(result.reason).toBe("UNREADABLE");
    expect(result.extractedText).toBe("id");
    expect(unrelated.status).toBe("error");
    expect(unrelated.reason).toBe("INVALID_DOCUMENT");
  });

  it("accepts student IDs using academic keywords and a matching name token", () => {
    const result = validateRecognizedText(
      "front_id",
      "BENGUET STATE COLLEGE STUDENT Brian O. Conner ID NO 2025-1047",
      { firstName: "Brian", lastName: "Conner" },
    );

    expect(result.status).toBe("success");
    expect(result.nameMatched).toBe(true);
  });

  it("accepts readable back-of-ID text without requiring the applicant first name", () => {
    const result = validateRecognizedText(
      "back_id",
      "IDENTIFICATION CARD. STUDENT ID No. Address: Barangay Pico. Birthdate. Signature. PERSON TO CONTACT IN CASE OF EMERGENCY. RULES ON THE USE OF THIS ID CARD. VALID ISSUED ID.",
      { profileBirthDate: "01/15/2005" },
    );
    const cardStructureResult = validateRecognizedText(
      "back_id",
      "IDENTIFICATION CARD. NAME: MARIA SANTOS. ADDRESS: BARANGAY PICO. SIGNATURE. PROPERTY OF.",
    );

    expect(result.status).toBe("success");
    expect(result.isValid).toBe(true);
    expect(result.badgeText).toBe("Verified");
    expect(cardStructureResult.status).toBe("success");
  });

  it("accepts a school ID back listing a guardian without matching the applicant first name", () => {
    const result = validateRecognizedText(
      "validIdBack",
      "PERSON TO CONTACT IN CASE OF EMERGENCY Name: Rudy Bakisan Address: La Trinidad, Benguet",
      { firstName: "Maria", lastName: "Bakisan" },
    );

    expect(result.status).toBe("success");
    expect(result.isValid).toBe(true);
    expect(result.matchedKeywords).toContain("emergency");
  });

  it("rejects readable text that has no positive back-of-ID cue", () => {
    const result = validateRecognizedText(
      "validIdBack",
      "Keep this document safe and store it securely for future reference.",
    );

    expect(result.status).toBe("error");
    expect(result.message).toBe(
      "Could not confirm this is the back of a valid ID. Please upload a clear photo of the back side of your ID.",
    );
  });

  it("requires at least 15 readable characters and a positive back cue", () => {
    const result = validateRecognizedText("validIdBack", "Printed text here");

    expect(result.status).toBe("error");
    expect(result.message).toBe(
      "Could not confirm this is the back of a valid ID. Please upload a clear photo of the back side of your ID.",
    );
  });

  it("rejects front-side headers uploaded as the back", () => {
    const result = validateRecognizedText(
      "validIdBack",
      "STUDENT NUMBER 2025-1047 DATE OF BIRTH 01/15/2005",
    );

    expect(result.status).toBe("error");
    expect(result.errorCode).toBe("FRONT_IMAGE_ON_BACK");
    expect(result.message).toBe("This looks like the front of your ID. Please upload the back side.");
  });

  it("detects an exact duplicate front image before running OCR", async () => {
    const front = new File(["same image bytes"], "front.png", { type: "image/png" });
    const back = new File(["same image bytes"], "back.png", { type: "image/png" });
    const result = await scanDocument(back, "validIdBack", { frontImageFile: front });

    expect(result.errorCode).toBe("FRONT_IMAGE_ON_BACK");
    expect(result.message).toBe("This looks like the front of your ID. Please upload the back side.");
  });

  it("gives a specific retake message for backs with too little readable text", () => {
    const result = validateRecognizedText("validIdBack", "ID");

    expect(result.status).toBe("UNREADABLE");
    expect(result.message).toBe(
      "Image is too blurry or dark to read. Please retake the back of your ID in brighter lighting.",
    );
  });

  it("uses strict back-side cues and checks a printed birthdate when supplied", () => {
    const result = validateRecognizedText(
      "validIdBack",
      "STUDENT ID NO. 2025-1047. PERSON TO CONTACT IN CASE OF EMERGENCY. SIGNATURE. RULES ON USE OF THIS ID. Birthdate: 12/31/2000.",
      { profileBirthDate: "2000-12-31" },
    );
    const specimenCard = validateRecognizedText(
      "validIdBack",
      "Specimen. Address. Student Identification Card. ID NUMBER. COURSE: IT.",
    );
    const unrelatedCertificate = validateRecognizedText(
      "validIdBack",
      "CERTIFICATE OF RESIDENCY. Barangay Pico. Resident address details are listed here.",
    );

    expect(result.status).toBe("success");
    expect(result.birthdateMatched).toBe(true);
    expect(specimenCard.errorCode).toBe("FRONT_IMAGE_ON_BACK");
    expect(unrelatedCertificate.status).toBe("error");
    expect(unrelatedCertificate.reason).toBe("INVALID_DOCUMENT");
  });

  it("recognizes positive cues with common OCR character substitutions", () => {
    expect(hasBackIdVerificationEvidence("PR0PERTY 0F THE BEARER")).toBe(true);
    expect(hasBackIdVerificationEvidence("EMERGEN" + "GY CONTACT INFORMATION")).toBe(true);
    expect(hasBackIdVerificationEvidence("PERSON TO CONTACT IN CASE OF EMERGENCY")).toBe(true);
    expect(hasBackIdVerificationEvidence("Address: Barangay Pico")).toBe(false);

    const result = validateRecognizedText(
      "back_id",
      "ID NO. 1047. PERSON TO CONTACT IN CASE OF EMERGENCY. Address and Birth Date.",
    );
    expect(result.status).toBe("success");
  });

  it("sends a back with one valid cue for verification", () => {
    const result = validateRecognizedText(
      "back_id",
      "SIGNATURE OF THE REGISTERED CARD HOLDER.",
    );

    expect(result.status).toBe("needs_review");
    expect(result.isValid).toBe(true);
    expect(result.badgeText).toBe("For Verification");
  });

  it.each([
    ["01/15/2005", "2005-01-15"],
    ["2005-01-15", "2005-01-15"],
    ["January 15, 2005", "2005-01-15"],
    ["15 Sept 2005", "2005-09-15"],
    ["O1/15/2O05", "2005-01-15"],
  ])("detects and normalizes printed DOB %s", (printedDate, expectedDate) => {
    const result = validateRecognizedText(
      "back_id",
      `DATE OF BIRTH: ${printedDate}. SIGNATURE. PROPERTY OF THE BEARER.`,
      { profileBirthDate: expectedDate },
    );

    expect(result.status).toBe("success");
    expect(result.parsedDates).toContain(expectedDate);
    expect(result.birthdateMatched).toBe(true);
  });

  it("rejects a printed birthdate that does not match the KK form", () => {
    const result = validateRecognizedText(
      "back_id",
      "DOB: 01/15/2005. SIGNATURE. PROPERTY OF THE BEARER.",
      { profileBirthDate: "2004-01-15" },
    );

    expect(result.errorCode).toBe("BIRTHDATE_MISMATCH");
    expect(result.message).toBe(
      "The birthdate on the back of this ID does not match the birthdate in your KK Profiling form.",
    );
  });

  it("does not penalize a back without a printed birthdate", () => {
    const oneCue = validateRecognizedText(
      "back_id",
      "SIGNATURE OF THE REGISTERED CARD HOLDER.",
      { profileBirthDate: "2005-01-15" },
    );
    const twoCues = validateRecognizedText(
      "back_id",
      "SIGNATURE. PROPERTY OF THE BEARER.",
      { profileBirthDate: "2005-01-15" },
    );

    expect(oneCue.status).toBe("needs_review");
    expect(twoCues.status).toBe("success");
  });

  it("verifies one-cue backs when surname or address matches the applicant", () => {
    const surname = validateRecognizedText(
      "back_id",
      "PERSON TO CONTACT. NAME: SANTOS.",
      { lastName: "Santos" },
    );
    const address = validateRecognizedText(
      "back_id",
      "SIGNATURE. ADDRESS: LA TRINIDAD, BENGUET.",
      { profileAddress: "La Trinidad, Benguet" },
    );

    expect(surname.badgeText).toBe("Verified");
    expect(address.badgeText).toBe("Verified");
  });

  it.each([
    [
      "CERTIFICATE OF RESIDENCY. PUNONG BARANGAY. BONAFIDE RESIDENT.",
      "This looks like a Certificate of Residency. Please upload the back side of your Valid ID.",
    ],
    [
      "CERTIFICATE OF LIVE BIRTH. MUNICIPAL CIVIL REGISTRAR.",
      "This looks like a Birth Certificate. Please upload the back side of your Valid ID.",
    ],
    [
      "CERTIFICATE OF ENROLLMENT. OFFICIAL RECEIPT. ASSESSMENT FORM.",
      "This looks like an academic/school form, not the back of an ID. Please upload the back side of your Valid ID.",
    ],
    [
      "BARANGAY CLEARANCE. POLICE CLEARANCE. NBI CLEARANCE.",
      "This looks like a clearance certificate. Please upload the back side of your Valid ID.",
    ],
  ])("rejects non-ID documents before positive cues: %s", (text, message) => {
    const result = validateRecognizedText(
      "back_id",
      `${text} PERSON TO CONTACT IN CASE OF EMERGENCY. SIGNATURE.`,
    );

    expect(result.message).toBe(message);
  });

  it("flags a readable but mismatched ID for SK Admin verification", () => {
    const result = validateRecognizedText(
      "front_id",
      "BENGUET STATE COLLEGE STUDENT ID NO 2025-1047",
      { firstName: "Brian", lastName: "Conner" },
    );

    expect(result.status).toBe("error");
    expect(result.errorCode).toBe("NAME_MISMATCH");
    expect(result.reason).toBe("NAME_MISMATCH");
    expect(result.extractedText).toContain("benguet state college");
  });

  it("rejects a low-income certificate even if it mentions residency and six months", () => {
    const result = validateRecognizedText(
      "certificate",
      "CERTIFICATE OF LOW-INCOME OF PARENTS OR GUARDIAN. Applicant is a resident of Barangay Pico for 6 months.",
    );

    expect(result.status).toBe("error");
    expect(result.errorCode).toBe("UNRECOGNIZED_DOCUMENT");
  });

  it("rejects a grade sheet as a residency certificate", () => {
    const result = validateRecognizedText(
      "certificate",
      "Easage Pass Grade First Semester Units Dean",
    );

    expect(result.status).toBe("error");
    expect(result.reason).toBe("INVALID_DOCUMENT");
    expect(result.errorCode).toBe("UNRECOGNIZED_DOCUMENT");
  });

  it("normalizes case, punctuation, and whitespace for document checks", () => {
    expect(normalizeRecognizedText("  BARANGAY-PICO,\nResidency! ")).toBe(
      "barangay pico residency",
    );
  });

  it.each([
    "CERTIFICATE OF RESIDENCY. Barangay Pico, La Trinidad. Maria Santos is a resident for 6 months.",
    "CERTIFICATE OF RESIDENCY. Punong Barangay. Maria Santos has lived here for 6 months.",
  ])("accepts residency evidence with a supported local indicator: %s", (text) => {
    const result = validateRecognizedText("certificate", text);

    expect(result.status).toBe("success");
    expect(result.isValid).toBe(true);
  });

  it("requires a recognized birth-certificate keyword before checking the name", () => {
    const unrelated = validateRecognizedText(
      "birth_certificate",
      "Easage Pass Grade. Maria Santos. First Semester.",
      { firstName: "Maria", lastName: "Santos" },
    );
    const valid = validateRecognizedText(
      "birth_certificate",
      "PSA Certificate of Live Birth. Maria Santos.",
      { firstName: "Maria", lastName: "Santos" },
    );

    expect(unrelated.reason).toBe("INVALID_DOCUMENT");
    expect(valid.status).toBe("success");
  });

  it("accepts supported civil registrar wording but rejects enrollment documents as birth certificates", () => {
    const valid = validateRecognizedText(
      "birth_certificate",
      "Municipal Civil Registrar. Maria Santos.",
      { firstName: "Maria", lastName: "Santos" },
    );
    const enrollment = validateRecognizedText(
      "birth_certificate",
      "Certificate of Enrollment. Registrar. First Semester. Maria Santos.",
      { firstName: "Maria", lastName: "Santos" },
    );

    expect(valid.status).toBe("success");
    expect(enrollment.reason).toBe("INVALID_DOCUMENT");
  });

  it("accepts cropped PSA forms with two body phrases and allows barangay in a parent address", () => {
    const cropped = validateRecognizedText(
      "birth_certificate",
      "Easage BC. Attendant at birth. Born alive. Father: Juan Santos. Address: Barangay Pico.",
      { firstName: "Maria", lastName: "Santos" },
    );
    const fullCertificateWithAddress = validateRecognizedText(
      "birth_certificate",
      "Philippine Statistics Authority. Birth Certificate. Maria Santos. Mother: Ana Santos. Address: Barangay Pico.",
      { firstName: "Maria", lastName: "Santos" },
    );

    expect(cropped.status).toBe("success");
    expect(fullCertificateWithAddress.status).toBe("success");
  });

  it("normalizes common OCR digit swaps and accepts PSA informant certification text", () => {
    const headerTypo = validateRecognizedText(
      "birth_certificate",
      "PSA L1ve B1rth. Maria Santos.",
      { firstName: "Maria", lastName: "Santos" },
    );
    const bodyMarkers = validateRecognizedText(
      "birth_certificate",
      "Certification of informant. Medical records. Informant. Barangay Pico. Maria Santos.",
      { firstName: "Maria", lastName: "Santos" },
    );

    expect(headerTypo.status).toBe("success");
    expect(bodyMarkers.status).toBe("success");
  });

  it("rejects cropped school and barangay assistance documents as birth certificates", () => {
    const schoolDocument = validateRecognizedText(
      "birth_certificate",
      "Attendant at birth. Born alive. First Semester. Final Grade. Maria Santos.",
      { firstName: "Maria", lastName: "Santos" },
    );
    const barangayCertificate = validateRecognizedText(
      "birth_certificate",
      "Certificate of Live Birth. Punong Barangay. Cash for Work. Maria Santos.",
      { firstName: "Maria", lastName: "Santos" },
    );

    expect(schoolDocument.reason).toBe("INVALID_DOCUMENT");
    expect(barangayCertificate.reason).toBe("INVALID_DOCUMENT");
  });

  it.each([
    "Certificate of Residency. Live Birth. Maria Santos.",
    "Certificate of Enrollment. Live Birth. Maria Santos.",
    "First Semester. Live Birth. Maria Santos.",
    "Second Semester. Live Birth. Maria Santos.",
    "Final Grade. Live Birth. Maria Santos.",
    "Pass Grade. Live Birth. Maria Santos.",
    "Cash for Work. Live Birth. Maria Santos.",
    "Certificate of Indigency. Live Birth. Maria Santos.",
    "Low Income. Live Birth. Maria Santos.",
    "Student ID. Live Birth. Maria Santos.",
    "Driver License. Live Birth. Maria Santos.",
  ])("rejects explicitly incompatible birth-certificate text: %s", (text) => {
    const result = validateRecognizedText(
      "birth_certificate",
      text,
      { firstName: "Maria", lastName: "Santos" },
    );

    expect(result.reason).toBe("INVALID_DOCUMENT");
  });

  it("reports a mismatch when a visible birth-certificate header has neither applicant name", () => {
    const result = validateRecognizedText(
      "birth_certificate",
      "Certificate of Live Birth. Father: John Doe. Mother: Jane Doe.",
      { firstName: "Maria", lastName: "Santos" },
    );

    expect(result.reason).toBe("NAME_MISMATCH");
  });

  it("requires the applicant name to match after a document type passes", () => {
    const birthCertificate = validateRecognizedText(
      "birth_certificate",
      "Certificate of Live Birth. Maria Santos.",
      { firstName: "Alice", lastName: "Person" },
    );

    expect(birthCertificate.reason).toBe("NAME_MISMATCH");
  });

  it("rejects ID-front school and barangay documents despite matching ID-like keywords", () => {
    const gradeSheet = validateRecognizedText(
      "front_id",
      "Student ID. First Semester. Final Grade. Maria Santos.",
      { firstName: "Maria", lastName: "Santos" },
    );
    const barangayLetter = validateRecognizedText(
      "front_id",
      "Republic of the Philippines. To Whom It May Concern. Barangay Pico.",
      { firstName: "Maria", lastName: "Santos" },
    );

    expect(gradeSheet.reason).toBe("INVALID_DOCUMENT");
    expect(barangayLetter.reason).toBe("INVALID_DOCUMENT");
  });

  it("validates 2x2 photos with lightweight OCR and rejects text-heavy documents", () => {
    const photo = validateRecognizedText("profile_picture", "Maria Santos");
    const certificate = validateRecognizedText(
      "profile_picture",
      "This is to certify that Maria Santos is a resident of Barangay Pico.",
    );
    const gradeSheet = validateRecognizedText(
      "profile_picture",
      "Student result shows first semester units and final grade in the curriculum for the current term.",
    );

    expect(photo.status).toBe("success");
    expect(certificate.reason).toBe("INVALID_DOCUMENT");
    expect(certificate.message).toBe("Upload a 2x2 ID picture, not a document.");
    expect(gradeSheet.reason).toBe("INVALID_DOCUMENT");
  });

  it("returns UNREADABLE rather than accepting empty OCR text for a profile photo", () => {
    const result = validateRecognizedText("profile_picture", "");

    expect(result.status).toBe("UNREADABLE");
    expect(result.success).toBe(false);
  });

  it.each([
    "CERTIFICATE OF ENROLLMENT (COE). Maria Santos is a resident of Barangay Pico, La Trinidad and has lived here for 1 year.",
    "CLI. Maria Santos is a resident of Barangay Pico, La Trinidad and has lived here for 1 year.",
    "CERTIFICATE OF LOW INCOME. Maria Santos is a resident of Barangay Pico, La Trinidad and has lived here for 1 year.",
  ])("rejects a non-residency certificate that includes residency details: %s", (text) => {
    const result = validateRecognizedText("certificate", text);

    expect(result.status).toBe("error");
    expect(result.errorCode).toBe("UNRECOGNIZED_DOCUMENT");
  });

  it("requires residency-specific wording and the six-month requirement", () => {
    const genericCertificate = validateRecognizedText(
      "certificate",
      "CERTIFICATE OF GOOD MORAL CHARACTER. Applicant completed the program 6 months ago.",
    );
    const residencyCertificate = validateRecognizedText(
      "certificate",
      "CERTIFICATE OF RESIDENCY. This certifies that Maria Santos is a resident of Barangay Pico, La Trinidad and has lived here for 6 months.",
      { firstName: "Maria", lastName: "Santos" },
    );

    expect(genericCertificate.errorCode).toBe("UNRECOGNIZED_DOCUMENT");
    expect(residencyCertificate.status).toBe("success");
    expect(residencyCertificate.isValid).toBe(true);
  });

  it("checks a readable residency document's name after its duration requirement", () => {
    const result = validateRecognizedText(
      "certificate",
      "CERTIFICATE OF RESIDENCY. Barangay Pico, La Trinidad. Maria Santos is a resident for 6 months.",
      { firstName: "Alice", lastName: "Person" },
    );

    expect(result.reason).toBe("NAME_MISMATCH");
    expect(result.extractedText).toContain("maria santos");
  });

  it("rejects a residency certificate that states only five months", () => {
    const result = validateRecognizedText(
      "certificate",
      "CERTIFICATE OF RESIDENCY. This certifies that Maria Santos is a resident of Barangay Pico, La Trinidad and has lived here for 5 months.",
    );

    expect(result.status).toBe("error");
    expect(result.errorCode).toBe("RESIDENCY_TOO_SHORT");
    expect(result.message).toBe(
      "Upload a Barangay Pico Certificate of Residency.",
    );
  });

  it("does not accept a duration described as less than six months", () => {
    const result = validateRecognizedText(
      "certificate",
      validResidencyCertificate("less than 6 months"),
    );

    expect(result.status).toBe("error");
    expect(result.errorCode).toBe("RESIDENCY_DURATION_UNCONFIRMED");
  });

  it.each([
    "6 months",
    "seven (7) months",
    "1 year",
    "two years",
  ])("accepts a residency duration of %s", (duration) => {
    const result = validateRecognizedText("certificate", validResidencyCertificate(duration));

    expect(result.status).toBe("success");
    expect(result.isValid).toBe(true);
  });

  it("requests a manual check when the duration cannot be read from an issued residency certificate", () => {
    const result = validateRecognizedText(
      "certificate",
      "CERTIFICATE OF RESIDENCY. Barangay Pico, La Trinidad. Maria Santos is a resident of this barangay.",
    );

    expect(result.status).toBe("error");
    expect(result.errorCode).toBe("RESIDENCY_DURATION_UNCONFIRMED");
    expect(result.badgeText).toBe("Needs Manual Check");
  });

  it("requires a supported local residency indicator", () => {
    const result = validateRecognizedText(
      "certificate",
      "CERTIFICATE OF RESIDENCY. Barangay Pico. Maria Santos has lived here for 6 months.",
    );

    expect(result.status).toBe("success");
  });
});

describe("KK profiling manual review marker", () => {
  it("recognizes the explicit scanner-failure review note", () => {
    expect(isKKProfilingManualReview(KK_PROFILING_MANUAL_REVIEW_NOTE)).toBe(true);
    expect(isKKProfilingManualReview(null)).toBe(false);
  });
});
