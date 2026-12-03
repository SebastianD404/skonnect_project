import { doesOcrTextMatchName } from "@/lib/ocrNameVerification";
import {
  extractResidencyDuration,
  MINIMUM_RESIDENCY_MONTHS,
} from "@/lib/residency-requirement";
import {
  parseGradeReportText,
  type GradeReportDiagnostics,
} from "@/lib/grade-report-parser";

export type { GradeReportDiagnostics };

export function analyzeGradeReportText(text: string): GradeReportDiagnostics {
  const parsed = parseGradeReportText(text);
  return {
    detectedScale: parsed.detectedScale,
    estimatedGwa: parsed.estimatedGwa,
    gwaCheckStatus: parsed.gwaCheckStatus,
    meetsGwaRequirement: parsed.meetsGwaRequirement,
    gwaMessage: parsed.gwaMessage,
    hasPossibleFailingGrade: parsed.hasPossibleFailingGrade,
    flaggedSubjects: parsed.flaggedSubjects,
    flaggedGrades: parsed.flaggedGrades,
    possibleFailingGradeMessage: parsed.possibleFailingGradeMessage,
  };
}

type DocumentType =
  | "validIdFront"
  | "validIdBack"
  | "front_id"
  | "back_id"
  | "birth_certificate"
  | "profile_picture"
  | "certificate";
type NormalizedDocumentType =
  | "front_id"
  | "back_id"
  | "birth_certificate"
  | "profile_picture"
  | "certificate";

export type OcrValidationOptions = {
  firstName?: string;
  lastName?: string;
  middleInitial?: string;
  profileBirthDate?: string;
  profileAddress?: string;
  frontImageFile?: File | null;
};

export type DocumentVerificationFailureReason =
  | "NAME_MISMATCH"
  | "INVALID_DOCUMENT"
  | "UNREADABLE";

export type ScanResult = {
  success: boolean;
  status: "success" | "error" | "needs_review" | "UNREADABLE";
  badgeText: string;
  message: string;
  isValid: boolean;
  matchedKeywords: string[];
  text: string;
  error?: string;
  errorCode?: string;
  reason?: DocumentVerificationFailureReason;
  extractedText?: string;
  nameMatched?: boolean;
  parsedDates?: string[];
  birthdateMatched?: boolean;
};

const SCANNER_UNAVAILABLE_MESSAGE = "Scanner unavailable. Please try again.";
const UNREADABLE_DOCUMENT_MESSAGE = "Upload a clear document.";
const MINIMUM_OCR_CONFIDENCE = 30;
const MAX_ID_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const OCR_WORDS_TO_NORMALIZE = [
  "IDENTIFICATION", "UNIVERSITY", "PHILIPPINES", "STUDENT", "COLLEGE", "CAMPUS",
  "REPUBLIC", "PASSPORT", "EMERGENCY", "ADDRESS", "BIRTHDATE", "CONTACT",
  "PHILSYS", "BARANGAY", "REGISTRAR", "VOTER", "POSTAL", "DRIVER", "SCHOOL",
  "BIRTH", "DATE", "NAME", "CARD", "UMID", "TIN", "SSS", "PRC", "ID", "NO",
];
const WORKER_PATH =
  "https://cdn.jsdelivr.net/npm/tesseract.js@v7.0.0/dist/worker.min.js";
const CORE_PATH =
  "https://cdn.jsdelivr.net/npm/tesseract.js-core@v7.0.0";
const LANGUAGE_PATH =
  "https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0_best_int";

const REQUIRED_ID_DOCUMENT_TERMS = [
  "Identification",
  "ID No",
  "Student ID",
  "School ID",
  "Republic of the Philippines",
  "Driver",
  "Passport",
  "National ID",
  "PhilHealth",
  "SSS",
  "UMID",
  "Voter",
];
const CERTIFICATE_TERMS = [
  "Certificate of Residency", "Barangay Pico", "Pico", "resident", "residing",
  "Certificate", "Residency",
];
const SCHOOL_OR_GRADE_TERMS = [
  "certificate of enrollment",
  "registrar",
  "first semester",
  "second semester",
  "final grade",
  "pass grade",
  "units",
  "dean",
  "transcript",
  "curriculum",
];
const RESIDENCY_TERMS = ["residency", "bonafide resident"];
const LOCAL_RESIDENCY_INDICATORS = [
  "barangay",
  "pico",
  "punong barangay",
  "la trinidad",
];
const BIRTH_CERTIFICATE_TERMS = [
  "live birth",
  "birth certificate",
  "civil registrar",
  "statistics authority",
  "republic of the philippines",
];
const BIRTH_CERTIFICATE_BODY_TERMS = [
  "marriage of parents",
  "born alive",
  "attendant",
  "ob-gyne",
  "ob gyne",
  "midwife",
  "informant",
  "medical records",
  "relationship to the child",
  "maiden name",
  "place of birth",
  "date of birth",
  "legitimate",
  "illegitimate",
];
const BIRTH_CERTIFICATE_DISQUALIFYING_TERMS = [
  "certificate of residency",
  "certificate of enrollment",
  "first semester",
  "second semester",
  "final grade",
  "pass grade",
  "cash for work",
  "certificate of indigency",
  "low income",
  "student id",
  "driver license",
];
const RESIDENCY_DISQUALIFYING_TERMS = [
  ...SCHOOL_OR_GRADE_TERMS,
  "cash for work",
  "low income",
  "indigency",
  "indigence",
  "certificate of good moral",
  "certificate of employment",
  "certificate of registration",
  "certificate of assistance",
];
const ID_DISQUALIFYING_TERMS = [
  "to whom it may concern",
  "punong barangay",
  "certificate of residency",
];
const ID_BACK_TERMS = [
  "emergency", "person to contact", "in case of", "guardian", "notify",
  "non transferable", "transferable", "premises", "bearer", "finder",
  "return to", "property of", "chest level", "valid until", "date of issue",
  "expiry", "signature", "registrar", "principal", "dean", "philsys", "psa",
  "pcn", "blood type", "restrictions", "conditions", "emergency contact",
];
const FRONT_ONLY_ID_TERMS = ["student number", "student no"];
const CLEAR_FRONT_ONLY_ID_TERMS = [
  "photo",
  "nationality",
  "height",
  "weight",
  "license no",
  "expiration date",
  "passport no",
];
const UNREADABLE_BACK_ID_MESSAGE =
  "Image too blurry. Retake photo.";
const UNREADABLE_ID_MESSAGE = "Image too blurry. Retake photo.";
const INVALID_FRONT_ID_MESSAGE = "Please upload a valid Front ID only.";
const INVALID_BACK_ID_MESSAGE = "Please upload a valid Back ID only.";
const NON_ID_BACK_DOCUMENT_MESSAGES = {
  residency: INVALID_BACK_ID_MESSAGE,
  birthCertificate: INVALID_BACK_ID_MESSAGE,
  academic: INVALID_BACK_ID_MESSAGE,
  clearance: INVALID_BACK_ID_MESSAGE,
} as const;
const NO_BACK_ID_CUES_MESSAGE = INVALID_BACK_ID_MESSAGE;
const BACK_ID_BIRTHDATE_MISMATCH_MESSAGE =
  "Birthdate doesn't match form.";
const FRONT_ID_BACKSIDE_MESSAGE = "Back ID detected. Upload Front ID.";
const BACK_ID_FRONTSIDE_MESSAGE = "Front ID detected. Upload Back ID.";
const ID_DETAILS_MISMATCH_MESSAGE = "Details don't match form.";
const PROFILE_PICTURE_DOCUMENT_TERMS = [
  "to whom it may concern",
  "this is to certify",
  "barangay",
  "registrar",
  "semester",
  "certificate",
];

type BrowserOcrWorker = Awaited<ReturnType<typeof createBrowserWorker>>;

let workerPromise: Promise<BrowserOcrWorker> | null = null;
let scanQueue: Promise<void> = Promise.resolve();

class InvalidIdImageError extends Error {}

function normalizeDocumentType(documentType: DocumentType): NormalizedDocumentType {
  if (documentType === "validIdFront") return "front_id";
  if (documentType === "validIdBack") return "back_id";
  return documentType;
}

async function createBrowserWorker() {
  const { createWorker } = await import("tesseract.js");
  return createWorker("eng", 1, {
    workerPath: WORKER_PATH,
    corePath: CORE_PATH,
    langPath: LANGUAGE_PATH,
    workerBlobURL: true,
  });
}

function getBrowserWorker() {
  if (!workerPromise) {
    workerPromise = createBrowserWorker();
  }
  return workerPromise;
}

function findMatches(text: string, keywords: string[]) {
  const normalize = (value: string) =>
    ` ${normalizeOcrText(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ")} `;
  const normalized = normalize(text);
  return keywords.filter((keyword) => normalized.includes(normalize(keyword)));
}

export function normalizeOcrText(text: string) {
  let normalized = text;
  for (const word of OCR_WORDS_TO_NORMALIZE) {
    const spacedWordPattern = word.split("").join("\\s*");
    normalized = normalized.replace(
      new RegExp(`\\b${spacedWordPattern}\\b`, "gi"),
      word,
    );
  }
  return normalized.replace(/\b(?:[A-Za-z]\s+){1,}[A-Za-z]\b/g, (word) => word.replace(/\s+/g, ""));
}

export function normalizeRecognizedText(text: string) {
  return normalizeOcrText(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasAnyPhrase(normalizedText: string, phrases: string[]) {
  return phrases.some((phrase) => {
    const normalizedPhrase = normalizeRecognizedText(phrase);
    return ` ${normalizedText} `.includes(` ${normalizedPhrase} `);
  });
}

function hasSchoolOrGradeTerms(normalizedText: string, allowedRegistrarPhrases: string[] = []) {
  const textWithoutAllowedRegistrarPhrases = allowedRegistrarPhrases.reduce(
    (remaining, phrase) =>
      remaining.split(normalizeRecognizedText(phrase)).join(" "),
    normalizedText,
  );
  return hasAnyPhrase(textWithoutAllowedRegistrarPhrases, SCHOOL_OR_GRADE_TERMS);
}

export function hasBackIdVerificationEvidence(text: string) {
  return findBackIdMatches(text).length > 0;
}

function normalizeDocumentHeaderText(text: string) {
  return normalizeOcrText(text)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getNonIdBackDocumentMessage(text: string) {
  const normalizedText = normalizeDocumentHeaderText(text);
  const has = (phrase: string) =>
    ` ${normalizedText} `.includes(` ${normalizeDocumentHeaderText(phrase)} `);

  if (
    has("CERTIFICATE OF RESIDENCY") ||
    has("PUNONG BARANGAY") ||
    has("BONAFIDE RESIDENT") ||
    has("BONA FIDE RESIDENT") ||
    (has("TO WHOM IT MAY CONCERN") && has("RESIDENCY"))
  ) {
    return NON_ID_BACK_DOCUMENT_MESSAGES.residency;
  }
  if (
    has("CERTIFICATE OF LIVE BIRTH") ||
    has("MUNICIPAL CIVIL REGISTRAR") ||
    has("OFFICE OF THE CIVIL REGISTRAR") ||
    has("LIVE BIRTH")
  ) {
    return NON_ID_BACK_DOCUMENT_MESSAGES.birthCertificate;
  }
  if ([
    "CERTIFICATE OF ENROLLMENT",
    "CERTIFICATE OF REGISTRATION",
    "REPORT OF GRADES",
    "TRANSCRIPT OF RECORDS",
    "OFFICIAL RECEIPT",
    "ASSESSMENT FORM",
  ].some(has)) {
    return NON_ID_BACK_DOCUMENT_MESSAGES.academic;
  }
  if (["BARANGAY CLEARANCE", "POLICE CLEARANCE", "NBI CLEARANCE"].some(has)) {
    return NON_ID_BACK_DOCUMENT_MESSAGES.clearance;
  }
  return null;
}

function normalizeBackIdText(text: string) {
  return text
    .toUpperCase()
    .replace(/0/g, "O")
    .replace(/1/g, "I")
    .replace(/C/g, "G")
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function findBackIdMatches(text: string) {
  const normalizedText = ` ${normalizeBackIdText(normalizeOcrText(text))} `;
  return ID_BACK_TERMS.filter((term) =>
    normalizedText.includes(` ${normalizeBackIdText(term)} `),
  );
}

function hasPhraseAfterBackIdNormalization(text: string, phrases: string[]) {
  const normalizedText = ` ${normalizeBackIdText(normalizeOcrText(text))} `;
  return phrases.some((phrase) =>
    normalizedText.includes(` ${normalizeBackIdText(phrase)} `),
  );
}

const MONTH_NUMBERS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};
const MONTH_PATTERN =
  "(?:JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUN(?:E)?|JUL(?:Y)?|AUG(?:UST)?|SEPT?(?:EMBER)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)";
const BACK_ID_DATE_PATTERN =
  `(?:[0-9O]{4}\\s*[-/.]\\s*[0-9O]{1,2}\\s*[-/.]\\s*[0-9O]{1,2}|[0-9O]{1,2}\\s*[/-]\\s*[0-9O]{1,2}\\s*[/-]\\s*[0-9O]{4}|${MONTH_PATTERN}\\.?\\s+[0-9]{1,2},?\\s+[0-9]{4}|[0-9]{1,2}\\s+${MONTH_PATTERN}\\.?\\s+[0-9]{4})`;

function formatBackIdDate(year: number, month: number, day: number) {
  if (year < 1000 || year > 9999) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseBackIdDateToken(token: string) {
  const normalizedToken = token.trim().toUpperCase();
  const monthDate = normalizedToken.match(
    new RegExp(`^(${MONTH_PATTERN})\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})$`),
  );
  const dayMonthDate = normalizedToken.match(
    new RegExp(`^(\\d{1,2})\\s+(${MONTH_PATTERN})\\.?\\s+(\\d{4})$`),
  );
  if (monthDate || dayMonthDate) {
    const monthName = (monthDate?.[1] ?? dayMonthDate?.[2] ?? "").slice(0, 3);
    const month = MONTH_NUMBERS[monthName];
    const day = Number(monthDate?.[2] ?? dayMonthDate?.[1]);
    const year = Number(monthDate?.[3] ?? dayMonthDate?.[3]);
    const parsedDate = formatBackIdDate(year, month, day);
    return parsedDate ? [parsedDate] : [];
  }

  if (!/^[0-9O]{1,4}\s*[-/.]\s*[0-9O]{1,2}\s*[-/.]\s*[0-9O]{1,4}$/.test(normalizedToken)) {
    return [];
  }
  const numericToken = normalizedToken.replace(/O/g, "0").replace(/\s/g, "");
  const parts = numericToken.split(/[-/.]/).map(Number);
  if (parts.length !== 3) return [];
  const [first, second, third] = parts;

  if (String(first).length === 4) {
    const parsedDate = formatBackIdDate(first, second, third);
    return parsedDate ? [parsedDate] : [];
  }
  if (String(third).length !== 4) return [];
  if (first > 12) {
    const parsedDate = formatBackIdDate(third, second, first);
    return parsedDate ? [parsedDate] : [];
  }
  if (second > 12) {
    const parsedDate = formatBackIdDate(third, first, second);
    return parsedDate ? [parsedDate] : [];
  }

  return [
    formatBackIdDate(third, first, second),
    formatBackIdDate(third, second, first),
  ].filter((date): date is string => Boolean(date));
}

function findBackIdBirthdates(text: string) {
  const normalizedText = normalizeOcrText(text).toUpperCase().replace(/\s+/g, " ");
  const pattern = new RegExp(
    `\\b(?:DATE\\s+OF\\s+BIRTH|BIRTHDATE|BIRTH\\s+DATE|DOB|BORN\\s+ON)\\s*[:#-]?\\s*(${BACK_ID_DATE_PATTERN})\\b`,
    "g",
  );
  const dates = new Set<string>();
  for (const match of normalizedText.matchAll(pattern)) {
    for (const parsedDate of parseBackIdDateToken(match[1])) dates.add(parsedDate);
  }
  return [...dates];
}

function isIdDocument(documentType: NormalizedDocumentType) {
  return documentType === "front_id" || documentType === "back_id";
}

function invalidResult(
  badgeText: string,
  message: string,
  text = "",
  errorCode?: string,
  reason?: DocumentVerificationFailureReason,
): ScanResult {
  return {
    success: false,
    status: "error",
    badgeText,
    message,
    isValid: false,
    matchedKeywords: [],
    text,
    extractedText: text,
    errorCode,
    reason: reason ?? (
      errorCode === "NAME_MISMATCH"
        ? "NAME_MISMATCH"
        : ["UNRECOGNIZED_DOCUMENT", "RESIDENCY_DURATION_UNCONFIRMED", "RESIDENCY_TOO_SHORT"].includes(errorCode ?? "")
          ? "INVALID_DOCUMENT"
          : undefined
    ),
  };
}

function unreadableResult(text: string, message = UNREADABLE_DOCUMENT_MESSAGE, errorCode = "LOW_CONFIDENCE"): ScanResult {
  return {
    ...invalidResult("Unreadable File", message, text, errorCode, "UNREADABLE"),
    status: "UNREADABLE",
  };
}

async function hasSameFileContents(first: File, second: File) {
  if (first === second) return true;
  if (first.size !== second.size) return false;
  const [firstBuffer, secondBuffer] = await Promise.all([
    first.arrayBuffer(),
    second.arrayBuffer(),
  ]);
  const firstBytes = new Uint8Array(firstBuffer);
  const secondBytes = new Uint8Array(secondBuffer);
  return firstBytes.every((value, index) => value === secondBytes[index]);
}

export function validateRecognizedText(
  documentType: DocumentType,
  text: string,
  options?: OcrValidationOptions,
): ScanResult {
  const normalizedDocumentType = normalizeDocumentType(documentType);
  const normalizedText = normalizeRecognizedText(text);
  if (!normalizedText) {
    if (isIdDocument(normalizedDocumentType)) {
      return unreadableResult(
        normalizedText,
        normalizedDocumentType === "back_id"
          ? UNREADABLE_BACK_ID_MESSAGE
          : UNREADABLE_ID_MESSAGE,
      );
    }
    return unreadableResult(normalizedText);
  }

  if (normalizedDocumentType === "profile_picture") {
    const wordCount = normalizedText.split(" ").filter(Boolean).length;
    if (
      wordCount >= 15 ||
      hasAnyPhrase(normalizedText, PROFILE_PICTURE_DOCUMENT_TERMS)
    ) {
      return invalidResult(
        "Invalid Document",
        "Upload a 2x2 ID picture, not a document.",
        normalizedText,
        "UNRECOGNIZED_DOCUMENT",
        "INVALID_DOCUMENT",
      );
    }

    return {
      success: true,
      status: "success",
      badgeText: "Verified",
      message: "2x2 ID Picture checked.",
      isValid: true,
      matchedKeywords: [],
      text: normalizedText,
      extractedText: normalizedText,
    };
  }

  if (normalizedDocumentType === "back_id") {
    const nonIdDocumentMessage = getNonIdBackDocumentMessage(text);
    if (nonIdDocumentMessage) {
      return invalidResult(
        "Invalid Document",
        nonIdDocumentMessage,
        normalizedText,
        "UNRECOGNIZED_DOCUMENT",
        "INVALID_DOCUMENT",
      );
    }

    const matchedKeywords = findBackIdMatches(text);
    const hasIdNumberAndAcademicFields =
      hasPhraseAfterBackIdNormalization(text, ["id number"]) &&
      hasPhraseAfterBackIdNormalization(text, ["course", "program", "year level"]);
    const hasFrontOnlyIndicators =
      hasPhraseAfterBackIdNormalization(text, FRONT_ONLY_ID_TERMS) ||
      hasPhraseAfterBackIdNormalization(text, CLEAR_FRONT_ONLY_ID_TERMS) ||
      hasIdNumberAndAcademicFields;
    if (hasFrontOnlyIndicators && matchedKeywords.length === 0) {
      return invalidResult(
        "Wrong Side",
        BACK_ID_FRONTSIDE_MESSAGE,
        normalizedText,
        "FRONT_IMAGE_ON_BACK",
        "INVALID_DOCUMENT",
      );
    }
    const readableCharacters = normalizedText.replace(/[^a-z0-9]/g, "").length;
    if (readableCharacters < 15) {
      return unreadableResult(normalizedText, UNREADABLE_BACK_ID_MESSAGE);
    }
    if (matchedKeywords.length === 0) {
      return invalidResult(
        "Unrecognized Document",
        NO_BACK_ID_CUES_MESSAGE,
        normalizedText,
        "UNRECOGNIZED_DOCUMENT",
        "INVALID_DOCUMENT",
      );
    }

    const parsedDates = findBackIdBirthdates(text);
    const normalizedOcrText = ` ${normalizeBackIdText(normalizeOcrText(text))} `;
    const normalizedLastName = options?.lastName
      ? normalizeBackIdText(options.lastName)
      : "";
    const hasMatchingSurname = Boolean(
      normalizedLastName &&
      normalizedOcrText.includes(` ${normalizedLastName} `),
    );
    const normalizedAddress = options?.profileAddress
      ? normalizeBackIdText(options.profileAddress)
      : "";
    const hasMatchingAddress = Boolean(
      normalizedAddress.length >= 4 &&
      normalizedOcrText.includes(` ${normalizedAddress} `),
    );
    const normalizedProfileBirthDate = options?.profileBirthDate
      ? parseBackIdDateToken(options.profileBirthDate)
      : [];
    const birthdateMatched = parsedDates.length > 0 &&
      normalizedProfileBirthDate.some((date) => parsedDates.includes(date));

    if (parsedDates.length > 0 && options?.profileBirthDate?.trim() && !birthdateMatched) {
      return {
        ...invalidResult(
          "Birthdate Mismatch",
          BACK_ID_BIRTHDATE_MISMATCH_MESSAGE,
          normalizedText,
          "BIRTHDATE_MISMATCH",
          "INVALID_DOCUMENT",
        ),
        parsedDates,
        birthdateMatched: false,
      };
    }

    const isVerified =
      birthdateMatched ||
      matchedKeywords.length >= 2 ||
      hasMatchingSurname ||
      hasMatchingAddress;
    return {
      success: true,
      status: isVerified ? "success" : "needs_review",
      badgeText: isVerified ? "Verified" : "For Verification",
      message: isVerified
        ? "ID back verified."
        : "Could not fully verify the back of this ID. It needs manual verification.",
      isValid: true,
      matchedKeywords,
      text: normalizedText,
      extractedText: normalizedText,
      parsedDates,
      ...(parsedDates.length > 0 && options?.profileBirthDate?.trim()
        ? { birthdateMatched: true }
        : {}),
    };
  }

  if (normalizedText.length < 10) {
    return unreadableResult(
      normalizedText,
      isIdDocument(normalizedDocumentType)
        ? UNREADABLE_ID_MESSAGE
        : UNREADABLE_DOCUMENT_MESSAGE,
    );
  }

  if (isIdDocument(normalizedDocumentType)) {
    if (
      normalizedDocumentType === "front_id" &&
      hasBackIdVerificationEvidence(text)
    ) {
      return invalidResult(
        "Wrong ID Side",
        FRONT_ID_BACKSIDE_MESSAGE,
        normalizedText,
        "BACK_IMAGE_IN_FRONT",
        "INVALID_DOCUMENT",
      );
    }

    const matchedKeywords = findMatches(normalizedText, REQUIRED_ID_DOCUMENT_TERMS);
    if (
      hasAnyPhrase(normalizedText, RESIDENCY_DISQUALIFYING_TERMS) ||
      hasAnyPhrase(normalizedText, ID_DISQUALIFYING_TERMS) ||
      matchedKeywords.length === 0
    ) {
      return invalidResult(
        "Unrecognized Document",
        INVALID_FRONT_ID_MESSAGE,
        normalizedText,
        "UNRECOGNIZED_DOCUMENT",
        "INVALID_DOCUMENT",
      );
    }

    if (
      normalizedDocumentType === "front_id" &&
      options?.firstName &&
      options.lastName
    ) {
      const nameMatched = doesOcrTextMatchName(
        options.firstName,
        options.lastName,
        normalizedText,
      );
      if (!nameMatched) {
        return {
          ...invalidResult(
            "Name Mismatch",
            ID_DETAILS_MISMATCH_MESSAGE,
            normalizedText,
            "NAME_MISMATCH",
            "NAME_MISMATCH",
          ),
          nameMatched: false,
        };
      }

      return {
        success: true,
        status: "success",
        badgeText: "Verified",
        message: "ID text verified.",
        isValid: true,
        matchedKeywords,
        text: normalizedText,
        extractedText: normalizedText,
        nameMatched: true,
      };
    }

    return {
      success: true,
      status: "success",
      badgeText: "Verified",
      message: "Document text verified.",
      isValid: true,
      matchedKeywords,
      text: normalizedText,
      extractedText: normalizedText,
    };
  }

  if (normalizedDocumentType === "birth_certificate") {
    const birthLabelText = normalizedText.replace(/0/g, "o").replace(/1/g, "i");
    const headerMatches = findMatches(birthLabelText, BIRTH_CERTIFICATE_TERMS);
    const matchedBodyTerms = findMatches(birthLabelText, BIRTH_CERTIFICATE_BODY_TERMS);
    const bodyMatches = matchedBodyTerms.filter((term, index) =>
      matchedBodyTerms.findIndex(
        (candidate) => normalizeRecognizedText(candidate) === normalizeRecognizedText(term),
      ) === index,
    );
    const matchedKeywords = [...headerMatches, ...bodyMatches];
    if (
      hasAnyPhrase(birthLabelText, BIRTH_CERTIFICATE_DISQUALIFYING_TERMS) ||
      (headerMatches.length === 0 && bodyMatches.length < 2)
    ) {
      return invalidResult(
        "Unrecognized Document",
        "Upload a valid Birth Certificate.",
        normalizedText,
        "UNRECOGNIZED_DOCUMENT",
        "INVALID_DOCUMENT",
      );
    }

    if (
      options?.firstName &&
      options.lastName &&
      !hasAnyPhrase(normalizedText, [options.firstName, options.lastName])
    ) {
      return {
        ...invalidResult(
          "Name Mismatch",
          "Name on file does not match your profile.",
          normalizedText,
          "NAME_MISMATCH",
          "NAME_MISMATCH",
        ),
        nameMatched: false,
      };
    }

    return {
      success: true,
      status: "success",
      badgeText: "Verified",
      message: "Birth Certificate text verified.",
      isValid: true,
      matchedKeywords,
      text: normalizedText,
      extractedText: normalizedText,
      nameMatched: options?.firstName && options.lastName ? true : undefined,
    };
  }

  const matchedKeywords = findMatches(normalizedText, CERTIFICATE_TERMS);
  const hasResidencyPhrase = hasAnyPhrase(normalizedText, RESIDENCY_TERMS);
  const hasBirthRecordTerms = hasAnyPhrase(normalizedText, [
    "birth certificate",
    "live birth",
  ]);
  if (
    hasSchoolOrGradeTerms(normalizedText) ||
    (hasBirthRecordTerms && !hasResidencyPhrase) ||
    !hasResidencyPhrase ||
    !hasAnyPhrase(normalizedText, LOCAL_RESIDENCY_INDICATORS) ||
    matchedKeywords.length === 0
  ) {
    return invalidResult(
      "Unrecognized Document",
      "Upload a Barangay Pico Certificate of Residency.",
      normalizedText,
      "UNRECOGNIZED_DOCUMENT",
      "INVALID_DOCUMENT",
    );
  }

  const residencyDuration = extractResidencyDuration(normalizedText);
  if (!residencyDuration) {
    return invalidResult(
      "Needs Manual Check",
      "Upload a Barangay Pico Certificate of Residency.",
      normalizedText,
      "RESIDENCY_DURATION_UNCONFIRMED",
      "INVALID_DOCUMENT",
    );
  }

  if (residencyDuration.months < MINIMUM_RESIDENCY_MONTHS) {
    return invalidResult(
      "Residency Duration Too Short",
      "Upload a Barangay Pico Certificate of Residency.",
      normalizedText,
      "RESIDENCY_TOO_SHORT",
      "INVALID_DOCUMENT",
    );
  }

  if (
    options?.firstName &&
    options.lastName &&
    !doesOcrTextMatchName(options.firstName, options.lastName, normalizedText)
  ) {
    return {
      ...invalidResult(
        "Name Mismatch",
        "Name on file does not match your profile.",
        normalizedText,
        "NAME_MISMATCH",
        "NAME_MISMATCH",
      ),
      nameMatched: false,
    };
  }

  return {
    success: true,
    status: "success",
    badgeText: "Verified",
    message: "Certificate of Residency text verified.",
    isValid: true,
    matchedKeywords,
    text: normalizedText,
    extractedText: normalizedText,
    nameMatched: options?.firstName && options.lastName ? true : undefined,
  };
}

async function recognizeFile(file: File, isIdScan: boolean) {
  const queuedScan = scanQueue.then(async () => {
    const worker = await getBrowserWorker();
    await worker.setParameters({ tessedit_pageseg_mode: "11" });
    const isImageFile = file.type.toLowerCase().startsWith("image/") ||
      /\.(?:jpe?g|jfif|png|webp)$/i.test(file.name);
    const imageFile = isImageFile
      ? await preprocessImageForOcr(file)
      : file;
    const recognized = isIdScan
      ? await recognizeIdImage(worker, imageFile)
      : [await worker.recognize(imageFile)];
    const texts = recognized.map(({ data }) => normalizeOcrText(String(data.text ?? "")).trim()).filter(Boolean);
    return {
      text: texts.join("\n"),
      confidence: recognized.length > 0
        ? Math.max(...recognized.map(({ data }) => Number(data.confidence ?? 0)))
        : 0,
    };
  });
  scanQueue = queuedScan.then(() => undefined, () => undefined);
  return queuedScan;
}

async function canvasToPng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not prepare the image for text scanning."));
    }, "image/png");
  });
}

async function preprocessImageForOcr(file: File) {
  if (typeof createImageBitmap !== "function") return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }

  const scale = bitmap.width < 1000 ? 2 : bitmap.width < 1400 ? 1.5 : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context || typeof context.getImageData !== "function") return file;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);

    let imageData: ImageData;
    try {
      imageData = context.getImageData(0, 0, width, height);
    } catch {
      return file;
    }

    const pixels = imageData.data;
    const histogram = new Uint32Array(256);
    for (let index = 0; index < pixels.length; index += 4) {
      const luminance = Math.round(
        0.299 * pixels[index] + 0.587 * pixels[index + 1] + 0.114 * pixels[index + 2],
      );
      pixels[index] = luminance;
      pixels[index + 1] = luminance;
      pixels[index + 2] = luminance;
      histogram[luminance] += 1;
    }

    const pixelCount = width * height;
    const percentile = (fraction: number) => {
      const target = Math.max(1, Math.ceil(pixelCount * fraction));
      let total = 0;
      for (let value = 0; value < histogram.length; value += 1) {
        total += histogram[value];
        if (total >= target) return value;
      }
      return 255;
    };
    const low = percentile(0.02);
    const high = percentile(0.98);
    if (high <= low) return file;

    const range = high - low;
    for (let index = 0; index < pixels.length; index += 4) {
      const contrast = Math.max(
        0,
        Math.min(255, Math.round(((pixels[index] - low) / range) * 255)),
      );
      pixels[index] = contrast;
      pixels[index + 1] = contrast;
      pixels[index + 2] = contrast;
    }
    context.putImageData(imageData, 0, 0);

    let blob: Blob;
    try {
      blob = await canvasToPng(canvas);
    } catch {
      return file;
    }
    return new File([blob], file.name, {
      type: "image/png",
      lastModified: file.lastModified,
    });
  } finally {
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function recognizeIdImage(worker: BrowserOcrWorker, file: File) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new InvalidIdImageError("The selected ID image could not be opened.");
  });
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = width;
  sourceCanvas.height = height;

  try {
    const context = sourceCanvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Could not prepare the ID image for text scanning.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const imageData = context.getImageData(0, 0, width, height);
    const pixels = imageData.data;
    let minLuminance = 255;
    let maxLuminance = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const luminance = Math.round(
        0.299 * pixels[index] + 0.587 * pixels[index + 1] + 0.114 * pixels[index + 2],
      );
      pixels[index] = luminance;
      pixels[index + 1] = luminance;
      pixels[index + 2] = luminance;
      minLuminance = Math.min(minLuminance, luminance);
      maxLuminance = Math.max(maxLuminance, luminance);
    }

    if (maxLuminance - minLuminance < 12) {
      throw new InvalidIdImageError("The selected ID image appears blank.");
    }

    const range = Math.max(1, maxLuminance - minLuminance);
    const grayscalePixels = new Uint8ClampedArray(pixels.length);
    const invertedPixels = new Uint8ClampedArray(pixels.length);
    for (let index = 0; index < pixels.length; index += 4) {
      const gray = Math.max(0, Math.min(255, Math.round(((pixels[index] - minLuminance) / range) * 255)));
      grayscalePixels[index] = gray;
      grayscalePixels[index + 1] = gray;
      grayscalePixels[index + 2] = gray;
      grayscalePixels[index + 3] = 255;
      const inverted = 255 - gray;
      invertedPixels[index] = inverted;
      invertedPixels[index + 1] = inverted;
      invertedPixels[index + 2] = inverted;
      invertedPixels[index + 3] = 255;
    }

    const passCanvases = [document.createElement("canvas"), document.createElement("canvas")];
    try {
      const passPixels = [grayscalePixels, invertedPixels];
      const preparedFiles = await Promise.all(passCanvases.map(async (canvas, index) => {
        canvas.width = width;
        canvas.height = height;
        const passContext = canvas.getContext("2d");
        if (!passContext) throw new Error("Could not prepare the ID image for text scanning.");
        passContext.putImageData(new ImageData(passPixels[index], width, height), 0, 0);
        const blob = await canvasToPng(canvas);
        return new File([blob], `${file.name}-ocr-${index}.png`, { type: "image/png" });
      }));
      const standardResult = await worker.recognize(preparedFiles[0]);
      const invertedResult = await worker.recognize(preparedFiles[1]);
      return [standardResult, invertedResult];
    } finally {
      for (const canvas of passCanvases) {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  } finally {
    bitmap.close();
    sourceCanvas.width = 0;
    sourceCanvas.height = 0;
  }
}

export async function scanDocument(
  file: File,
  documentType: DocumentType,
  options?: OcrValidationOptions,
): Promise<ScanResult> {
  const normalizedDocumentType = normalizeDocumentType(documentType);
  const isId = isIdDocument(normalizedDocumentType);
  if (isId && file.size > MAX_ID_FILE_SIZE_BYTES) {
    return invalidResult("File Too Large", "File must be 10 MB or smaller.", "", "FILE_TOO_LARGE");
  }
  if (file.size === 0) {
    return unreadableResult("", UNREADABLE_DOCUMENT_MESSAGE, "INVALID_IMAGE");
  }
  const isJfif = /\.jfif$/i.test(file.name);
  if (
    isId &&
    !["image/jpeg", "image/jpg", "image/png", "image/webp", "image/jfif"].includes(file.type.toLowerCase()) &&
    !isJfif
  ) {
    return invalidResult("Unsupported File", "Unsupported file format.", "", "INVALID_FILE_FORMAT");
  }

  try {
    if (
      normalizedDocumentType === "back_id" &&
      options?.frontImageFile &&
      await hasSameFileContents(file, options.frontImageFile)
    ) {
      return invalidResult(
        "Wrong Side",
        BACK_ID_FRONTSIDE_MESSAGE,
        "",
        "FRONT_IMAGE_ON_BACK",
        "INVALID_DOCUMENT",
      );
    }
    const { text, confidence } = await recognizeFile(file, isId);
    if (!text.trim()) {
      return unreadableResult(text);
    }
    const result = validateRecognizedText(normalizedDocumentType, text, options);
    if (
      isId &&
      normalizedDocumentType !== "back_id" &&
      confidence < MINIMUM_OCR_CONFIDENCE &&
      result.status === "success"
    ) {
      return unreadableResult(
        result.text,
        UNREADABLE_ID_MESSAGE,
      );
    }
    return result;
  } catch (error) {
    if (isId && error instanceof InvalidIdImageError) {
      return unreadableResult("", error.message, "INVALID_IMAGE");
    }
    console.error("Browser document scanner failed to initialize or process the file.", error);
    const failedWorker = workerPromise;
    workerPromise = null;
    if (failedWorker) {
      try {
        const worker = await failedWorker;
        await worker.terminate();
      } catch (cleanupError) {
        console.error("Could not stop the failed browser OCR worker.", cleanupError);
      }
    }
    return unreadableResult("", SCANNER_UNAVAILABLE_MESSAGE, "SCANNER_UNAVAILABLE");
  }
}
