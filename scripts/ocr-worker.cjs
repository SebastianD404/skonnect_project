const fs = require("fs");
const path = require("path");
const { createRequire } = require("module");

const requireFromScript = createRequire(__filename);
const { createWorker, PSM } = requireFromScript("tesseract.js");

const ID_KEYWORDS = [
  "Republic of the Philippines",
  "Philippines",
  "Pilipinas",
  "Republika",
  "Filipino",
  "Filipina",
  "ID",
  "Identity",
  "Name",
  "Date of Birth",
  "Birth Date",
  "Address",
  "Sex",
  "Gender",
  "Male",
  "Female",
  "Civil Status",
  "Single",
  "Married",
  "Driver",
  "DRIVER",
  "License",
  "PHILHEALTH",
  "UMID",
  "TIN",
  "VOTER",
  "Student",
  "School",
  "University",
  "College",
  "Campus",
  "Pico",
  "La Trinidad",
  "Benguet",
  "Contact No",
  "Contact No.",
  "Emergency",
  "Information",
];

const FRONT_ID_TERMS = [
  "Photo",
  "Nationality",
  "Height",
  "Weight",
  "License No",
  "Expiration Date",
  "Passport No",
  "ID Number",
  "ID No",
  "ID No.",
  "Card Number",
  "Name",
  "Student",
  "College",
  "University",
  "School",
];

const CLEAR_FRONT_ID_TERMS = [
  "Photo",
  "Nationality",
  "Height",
  "Weight",
  "License No",
  "Expiration Date",
  "Passport No",
];

const BACK_ID_TERMS = [
  "Emergency",
  "Person to Contact",
  "In Case Of",
  "Guardian",
  "Notify",
  "Non-Transferable",
  "Transferable",
  "Premises",
  "Bearer",
  "Finder",
  "Return To",
  "Property Of",
  "Chest Level",
  "Valid Until",
  "Date Of Issue",
  "Expiry",
  "Signature",
  "Registrar",
  "Principal",
  "Dean",
  "PhilSys",
  "PSA",
  "PCN",
  "Blood Type",
  "Restrictions",
  "Conditions",
  "Emergency Contact",
];

const NON_ID_BACK_DOCUMENTS = [
  {
    terms: ["CERTIFICATE OF RESIDENCY", "PUNONG BARANGAY", "BONAFIDE RESIDENT", "BONA FIDE RESIDENT"],
    message: "This looks like a Certificate of Residency. Please upload the back side of your Valid ID.",
  },
  {
    terms: [
      "CERTIFICATE OF LIVE BIRTH",
      "MUNICIPAL CIVIL REGISTRAR",
      "OFFICE OF THE CIVIL REGISTRAR",
      "LIVE BIRTH",
    ],
    message: "This looks like a Birth Certificate. Please upload the back side of your Valid ID.",
  },
  {
    terms: [
      "CERTIFICATE OF ENROLLMENT",
      "CERTIFICATE OF REGISTRATION",
      "REPORT OF GRADES",
      "TRANSCRIPT OF RECORDS",
      "OFFICIAL RECEIPT",
      "ASSESSMENT FORM",
    ],
    message: "This looks like an academic/school form, not the back of an ID. Please upload the back side of your Valid ID.",
  },
  {
    terms: ["BARANGAY CLEARANCE", "POLICE CLEARANCE", "NBI CLEARANCE"],
    message: "This looks like a clearance certificate. Please upload the back side of your Valid ID.",
  },
];

const UNREADABLE_BACK_ID_MESSAGE =
  "Image is too blurry or dark to read. Please retake the back of your ID in brighter lighting.";
const NO_BACK_ID_CUES_MESSAGE =
  "Could not confirm this is the back of a valid ID. Please upload a clear photo of the back side of your ID.";
const FRONT_SIDE_MESSAGE =
  "This looks like the front of your ID. Please upload the back side.";

const CERTIFICATE_TERMS = [
  "Certificate of Residency",
  "Barangay Pico",
  "Pico",
  "resident",
  "residing",
  "Certificate",
  "Residency",
];

const CERTIFICATE_DOCUMENT_TERMS = [
  "Certificate of Residency",
  "certificate",
  "residency",
  "resident",
  "residing",
];

function normalizeText(text) {
  return text.toLowerCase();
}

function findMatches(text, keywords) {
  const normalized = normalizeText(text);
  return keywords.filter((keyword) => normalized.includes(keyword.toLowerCase()));
}

function normalizeHeaderText(text) {
  return normalizeOcrWorkerText(text)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeOcrWorkerText(text) {
  return text.replace(/\b(?:[A-Za-z]\s+){1,}[A-Za-z]\b/g, (word) =>
    word.replace(/\s+/g, ""),
  );
}

function getNonIdBackDocumentMessage(text) {
  const normalized = normalizeHeaderText(text);
  const has = (term) => (` ${normalized} `).includes(` ${normalizeHeaderText(term)} `);

  for (const document of NON_ID_BACK_DOCUMENTS) {
    if (document.terms.some(has)) return document.message;
  }
  if (has("TO WHOM IT MAY CONCERN") && has("RESIDENCY")) {
    return NON_ID_BACK_DOCUMENTS[0].message;
  }
  return null;
}

function normalizeBackIdText(text) {
  return text
    .toUpperCase()
    .replace(/0/g, "O")
    .replace(/1/g, "I")
    .replace(/C/g, "G")
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function findBackIdMatches(text) {
  const normalized = ` ${normalizeBackIdText(normalizeOcrWorkerText(text))} `;
  return BACK_ID_TERMS.filter((term) =>
    normalized.includes(` ${normalizeBackIdText(term)} `),
  );
}

function hasFrontOnlyBackIndicators(text) {
  const normalized = ` ${normalizeBackIdText(normalizeOcrWorkerText(text))} `;
  const has = (term) => normalized.includes(` ${normalizeBackIdText(term)} `);
  const hasStudentNumber = has("STUDENT NUMBER") || has("STUDENT NO");
  const hasIdNumberAndAcademicFields = has("ID NUMBER") &&
    ["COURSE", "PROGRAM", "YEAR LEVEL"].some(has);
  const hasClearFrontTerm = CLEAR_FRONT_ID_TERMS.some(has);
  return hasStudentNumber || hasIdNumberAndAcademicFields || hasClearFrontTerm;
}

async function main() {
  const inputPath = process.argv[2];
  const documentType = process.argv[3];

  if (!inputPath || !documentType) {
    process.stdout.write(JSON.stringify({ success: false, isValid: false, matchedKeywords: [], error: "Missing input path or document type." }));
    process.exit(1);
  }

  const inputExtension = path.extname(inputPath).toLowerCase();
  if (inputExtension === ".doc" || inputExtension === ".docx") {
    process.stdout.write(JSON.stringify({
      success: true,
      status: "needs_review",
      isValid: false,
      matchedKeywords: [],
      text: "",
      message: "Word document accepted. It will need manual verification.",
    }));
    return;
  }

  const sharp = requireFromScript("sharp");
  const fileBuffer = fs.readFileSync(inputPath);
  const workerPath = path.resolve(process.cwd(), "node_modules", "tesseract.js", "src", "worker-script", "node", "index.js");
  const corePath = path.resolve(process.cwd(), "node_modules", "tesseract.js-core", "tesseract-core.wasm.js");

  const worker = await createWorker("eng", 1, {
    workerPath,
    corePath,
  });

  try {
    await worker.load();
    await worker.reinitialize("eng");
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT.toString() });

    const processedBuffer = await sharp(fileBuffer)
      .grayscale()
      .normalize()
      .linear(1.5, -(128 * 1.5) + 128)
      .toBuffer();

    const { data } = await worker.recognize(processedBuffer);
    const rawText = String(data?.text || "");

    if (documentType === "skeap_valid_id") {
      process.stdout.write(JSON.stringify({
        success: true,
        isValid: false,
        matchedKeywords: [],
        text: rawText,
      }));
      return;
    }

    if (documentType === "front_id" || documentType === "back_id") {
      const genericMatches = findMatches(rawText, ID_KEYWORDS);
      const frontMatches = findMatches(rawText, FRONT_ID_TERMS);
      const backMatches = findBackIdMatches(rawText);
      // A school ID may legitimately mention Pico or Barangay Pico. Only
      // certificate-specific wording should exclude it from ID validation.
      const hasCertificateTerms = findMatches(rawText, CERTIFICATE_DOCUMENT_TERMS).length > 0;
      const looksLikeBackId = backMatches.length > 0;

      const hasGenericId = genericMatches.length >= 2;
      const isFrontId = frontMatches.length >= 1;
      const hasSchoolIdText = /\b(student|college|university|school|id no\.?|id\s*no\.?|id number)\b/i.test(rawText);
      const hasIdSignal = hasGenericId || hasSchoolIdText;

      let isValidId = false;
      let backIdMessage;
      let backIdErrorCode;
      if (documentType === "front_id") {
        isValidId = hasIdSignal && !hasCertificateTerms && (isFrontId || hasSchoolIdText);
      } else {
        const nonIdDocumentMessage = getNonIdBackDocumentMessage(rawText);
        const readableCharacters = (rawText.match(/[a-z0-9]/gi) || []).length;
        if (nonIdDocumentMessage) {
          backIdMessage = nonIdDocumentMessage;
          backIdErrorCode = "UNRECOGNIZED_DOCUMENT";
        } else if (readableCharacters < 15) {
          backIdMessage = UNREADABLE_BACK_ID_MESSAGE;
          backIdErrorCode = "LOW_CONFIDENCE";
        } else if (backMatches.length === 0 && hasFrontOnlyBackIndicators(rawText)) {
          backIdMessage = FRONT_SIDE_MESSAGE;
          backIdErrorCode = "FRONT_IMAGE_ON_BACK";
        } else if (backMatches.length === 0) {
          backIdMessage = NO_BACK_ID_CUES_MESSAGE;
          backIdErrorCode = "UNRECOGNIZED_DOCUMENT";
        } else {
          isValidId = true;
        }
      }

      const result = {
        success: true,
        isValid: isValidId,
        matchedKeywords: documentType === "back_id" ? backMatches : genericMatches,
        text: rawText,
        documentSide: looksLikeBackId ? "back" : "unknown",
        ...(documentType === "back_id"
          ? {
              status: isValidId ? "needs_review" : "error",
              badgeText: isValidId ? "For Verification" : "Invalid Document",
              message: backIdMessage || "Back-of-ID text cues found.",
              errorCode: backIdErrorCode,
            }
          : {}),
      };
      process.stdout.write(JSON.stringify(result));
      return;
    }

    const matchedKeywords = findMatches(rawText, CERTIFICATE_TERMS);
    const hasGeneralTerm = matchedKeywords.length > 0;
    const hasMinimumResidencyMonths = /\b(6|06|six)\b/i.test(rawText);
    const hasMonths = /\b(months?|mos\.?)\b/i.test(rawText);
    const result = {
      success: true,
      isValid: hasGeneralTerm && hasMinimumResidencyMonths && hasMonths,
      matchedKeywords,
      text: rawText,
    };

    process.stdout.write(JSON.stringify(result));
  } catch (error) {
    process.stdout.write(JSON.stringify({ success: false, isValid: false, matchedKeywords: [], error: String(error instanceof Error ? error.message : error) }));
  } finally {
    await worker.terminate();
  }
}

main().catch((error) => {
  process.stdout.write(JSON.stringify({ success: false, isValid: false, matchedKeywords: [], error: String(error instanceof Error ? error.message : error) }));
});
