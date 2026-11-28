import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  clip,
  endPath,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  StandardFonts,
  type PDFImage,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import { formatSkeapPermanentAddress } from "@/lib/grantee-address";
import { downloadPrivateDocument, getPrivateDocumentPath } from "@/lib/private-documents";
import { getPhotoUploadGroup } from "@/lib/skeap-upload";
import { normalizeSkeapSchoolName } from "@/lib/skeap-school";

type SkeapApplicationPdfInput = {
  applicantName?: string | null;
  gender?: string | null;
  age?: number | string | null;
  civilStatus?: string | null;
  registeredVoter?: boolean | null;
  parentGuardianRegisteredVoter?: boolean | null;
  parentGuardianVoterFullName?: string | null;
  parentGuardianName?: string | null;
  parentGuardianContact?: string | null;
  numberOfDependents?: number | null;
  permanentAddress?: string | null;
  dateOfBirth?: Date | string | null;
  placeOfBirth?: string | null;
  contactNumber?: string | null;
  emailAddress?: string | null;
  school?: string | null;
  educationLevel?: string | null;
  yearLevel?: string | null;
  currentCourse?: string | null;
  fathersName?: string | null;
  fathersOccupation?: string | null;
  fathersContact?: string | null;
  mothersMaidenName?: string | null;
  mothersOccupation?: string | null;
  mothersContact?: string | null;
  totalFamilyMonthlyIncome?: string | number | null;
  educationalBackground?: unknown;
  schoolHistory?: unknown;
  elementarySchool?: string | null;
  elementaryYearGraduated?: string | number | null;
  highSchool?: string | null;
  highSchoolYearGraduated?: string | number | null;
  college?: string | null;
  collegeYearGraduated?: string | number | null;
  vocational?: string | null;
  vocationalYearGraduated?: string | number | null;
  submittedAt?: Date | string | null;
  photoFileUrl?: string | null;
  uploadedFiles?: unknown;
};

type ApplicantPdfContext = {
  fullName?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  email?: string | null;
  contactNumber?: string | null;
  avatarUrl?: string | null;
  gender?: string | null;
  age?: number | string | null;
  civilStatus?: string | null;
  registeredNationalVoter?: string | null;
  address?: {
    sitio?: string | null;
    barangay?: string | null;
    municipality?: string | null;
    province?: string | null;
    addressLine?: string | null;
  };
};

const TEMPLATE_PATH = join(process.cwd(), "public", "SKEAP Application Form.pdf");
const PHOTO_X = (0.5 + 5.167) * 72;
const PHOTO_TOP = 137;
const PHOTO_SIZE = 2 * 72;

function toPdfSafeText(value: unknown, fallback = "N/A"): string {
  if (value === null || value === undefined) return fallback;
  const raw = String(value).trim();
  if (!raw) return fallback;
  return raw
    .replace(/[•·]/g, "|")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/₱/g, "PHP ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
}

function titleCase(value: string | null | undefined) {
  const text = toPdfSafeText(value);
  if (text.toLocaleLowerCase() === "n/a") return text;
  return text
    .toLocaleLowerCase()
    .replace(/(^|[\s-])(\p{L})/gu, (_match, separator: string, letter: string) =>
      `${separator}${letter.toLocaleUpperCase()}`
    );
}

function formattedDate(value: Date | string | null | undefined) {
  if (value === null || value === undefined || value === "") return "N/A";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.valueOf())) return "N/A";
  return date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function parseEducationalBackground(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch (error) {
      console.warn("Could not parse SKEAP educational background JSON.", error);
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function educationalValue(
  education: Record<string, unknown>,
  level: "elementary" | "highSchool" | "college" | "vocational",
  kind: "school" | "year",
  fallback: string | number | null | undefined
) {
  const nested = education[level];
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    const record = nested as Record<string, unknown>;
    const value = kind === "school" ? record.school : record.year ?? record.yearGraduated;
    if (typeof value === "string" || typeof value === "number") return value;
  } else if (kind === "school" && (typeof nested === "string" || typeof nested === "number")) {
    return nested;
  }

  const fields: Record<typeof level, { school: string[]; year: string[] }> = {
    elementary: { school: ["elementarySchool", "elemSchool"], year: ["elementaryYearGraduated", "elemYear"] },
    highSchool: { school: ["highSchool", "hsSchool"], year: ["highSchoolYearGraduated", "hsYear"] },
    college: { school: ["college", "collegeSchool"], year: ["collegeYearGraduated", "collegeYear"] },
    vocational: { school: ["vocational", "vocationalSchool"], year: ["vocationalYearGraduated", "vocationalYear"] },
  };
  for (const field of fields[level][kind]) {
    const value = education[field];
    if (typeof value === "string" || typeof value === "number") return value;
  }
  return fallback;
}

function checkedStatus(value: boolean | null | undefined, profileValue?: string | null) {
  if (typeof value === "boolean") return value;
  const normalized = profileValue?.trim().toLowerCase();
  if (["yes", "true", "1", "registered"].includes(normalized ?? "")) return true;
  if (["no", "false", "0", "not registered"].includes(normalized ?? "")) return false;
  return null;
}

type PdfPhotoAsset = {
  bytes: Uint8Array;
  contentType: "image/png" | "image/jpeg";
};

function supportedPhotoType(contentType: string | null | undefined): PdfPhotoAsset["contentType"] | null {
  const normalized = contentType?.split(";")[0]?.trim().toLowerCase();
  return normalized === "image/png" || normalized === "image/jpeg" ? normalized : null;
}

async function fetchProfilePhoto(urls: string[]): Promise<PdfPhotoAsset | null> {
  let configuredSupabaseHost: string | null = null;
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    try {
      configuredSupabaseHost = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname;
    } catch {
      console.warn("Skipping the configured Supabase host because its URL is invalid.");
    }
  }
  for (const url of urls) {
    const privatePath = getPrivateDocumentPath(url);
    if (privatePath) {
      try {
        const file = await downloadPrivateDocument(privatePath);
        const contentType = supportedPhotoType(file.type);
        if (!contentType) {
          console.warn(`Skipping private SKEAP profile photo with unsupported content type "${file.type || "unknown"}".`);
          continue;
        }
        return { bytes: new Uint8Array(await file.arrayBuffer()), contentType };
      } catch (error) {
        console.warn("Skipping private SKEAP profile photo after a download failure.", error);
        continue;
      }
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      console.warn("Skipping invalid SKEAP profile photo URL.");
      continue;
    }

    const isSupabaseHost =
      parsedUrl.hostname.endsWith(".supabase.co") || parsedUrl.hostname === configuredSupabaseHost;
    if (parsedUrl.protocol !== "https:" || !isSupabaseHost) {
      console.warn("Skipping SKEAP profile photo from an unapproved URL host.");
      continue;
    }

    try {
      const response = await fetch(parsedUrl);
      if (!response.ok) {
        console.warn(`Skipping SKEAP profile photo; storage returned HTTP ${response.status}.`);
        continue;
      }
      const contentType = supportedPhotoType(response.headers.get("content-type"));
      if (!contentType) {
        console.warn("Skipping SKEAP profile photo with an unsupported content type.");
        continue;
      }
      return { bytes: new Uint8Array(await response.arrayBuffer()), contentType };
    } catch (error) {
      console.warn("Skipping SKEAP profile photo after a fetch failure.", error);
    }
  }
  return null;
}

function deriveApplicantName(application: SkeapApplicationPdfInput, context: ApplicantPdfContext) {
  const profileName = [context.firstName, context.middleName, context.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
  return titleCase(profileName || context.fullName?.trim() || application.applicantName?.trim() || "N/A");
}

function drawFieldLine(
  page: PDFPage,
  text: string,
  templateBaseline: number,
  placeholderX: number,
  underlineWidth: number,
  font: PDFFont
) {
  const value = toPdfSafeText(text);
  const lineStartX = placeholderX - 3;
  const lineEndX = placeholderX + underlineWidth;
  const lineY = templateBaseline - 2.5;
  const maskBottom = lineY - 3;
  const maskTop = templateBaseline + 12;
  page.drawRectangle({
    x: lineStartX,
    y: maskBottom,
    width: lineEndX - lineStartX,
    height: maskTop - maskBottom,
    color: rgb(1, 1, 1),
  });
  page.drawLine({
    start: { x: lineStartX, y: lineY },
    end: { x: lineEndX, y: lineY },
    thickness: 0.75,
    color: rgb(0, 0, 0),
  });
  const textX = lineStartX + 3;
  const maxWidth = lineEndX - textX;
  const fittedSize = fitFontSize(value, font, maxWidth);
  page.drawText(value, {
    x: textX,
    y: lineY + 2.5,
    size: fittedSize,
    font,
    color: rgb(0, 0, 0),
  });
}

function drawPlaceholderMask(page: PDFPage, x: number, baseline: number, width: number) {
  const bottom = baseline - 3.3;
  const top = baseline + 12;
  page.drawRectangle({
    x,
    y: bottom,
    width,
    height: top - bottom,
    color: rgb(1, 1, 1),
  });
}

function fitFontSize(text: string, font: PDFFont, maxWidth: number) {
  let fontSize = 12;
  while (fontSize > 8 && font.widthOfTextAtSize(text, fontSize) > maxWidth) {
    fontSize -= 0.5;
  }
  return fontSize;
}

export async function generateSkeapApplicationPdf(
  application: SkeapApplicationPdfInput,
  context: ApplicantPdfContext = {}
) {
  const pdf = await PDFDocument.load(readFileSync(TEMPLATE_PATH));
  pdf.setTitle("SKEAP Application Form");
  pdf.setAuthor("Sangguniang Kabataan of Barangay Pico");
  pdf.setSubject("Educational Assistance Program application");

  const regular = await pdf.embedFont(StandardFonts.TimesRoman);

  const photoCandidates = Array.from(new Set([
    getPhotoUploadGroup(application.uploadedFiles)?.url,
    application.photoFileUrl,
    context.avatarUrl,
  ].flatMap((value) => typeof value === "string" && value.trim() ? [value.trim()] : [])));
  let photo: PDFImage | null = null;
  try {
    const photoAsset = await fetchProfilePhoto(photoCandidates);
    if (photoAsset) {
      photo = photoAsset.contentType === "image/png"
        ? await pdf.embedPng(photoAsset.bytes)
        : await pdf.embedJpg(photoAsset.bytes);
    }
  } catch (error) {
    console.warn("Unable to embed SKEAP applicant photo; generating the PDF without it.", error);
  }
  const firstPage = pdf.getPage(0);
  const pageHeight = firstPage.getHeight();
  if (pdf.getPageCount() !== 2) {
    throw new Error("The SKEAP Word-form PDF template must contain exactly two pages.");
  }

  const voterStatus = checkedStatus(application.registeredVoter, context.registeredNationalVoter);
  const applicantName = deriveApplicantName(application, context);
  const education = parseEducationalBackground(application.schoolHistory ?? application.educationalBackground);
  const formattedAddress = formatSkeapPermanentAddress({
    sitio: context.address?.sitio,
    barangay: context.address?.barangay,
    municipality: context.address?.municipality,
    province: context.address?.province,
    addressLine: context.address?.addressLine,
  }, application.permanentAddress);
  const address = formattedAddress === "Not specified" ? "N/A" : titleCase(formattedAddress);
  const course = application.educationLevel === "Junior High School"
    ? ""
    : application.currentCourse === "N/A"
      ? ""
      : titleCase(application.currentCourse);

  drawPlaceholderMask(firstPage, 160.2, 520.1, 63);
  drawPlaceholderMask(firstPage, 270.2, 520.1, 57);
  const voterBoxSize = 9;
  for (const [x, checked] of [[162, voterStatus === true], [272, voterStatus === false]] as const) {
    firstPage.drawRectangle({
      x,
      y: 521.1,
      width: voterBoxSize,
      height: voterBoxSize,
      borderColor: rgb(0, 0, 0),
      borderWidth: 0.75,
    });
    if (checked) {
      firstPage.drawLine({
        start: { x: x + 1.5, y: 526.1 },
        end: { x: x + 3.5, y: 523.6 },
        thickness: 1,
        color: rgb(0, 0, 0),
      });
      firstPage.drawLine({
        start: { x: x + 3.5, y: 523.6 },
        end: { x: x + 7.5, y: 528.1 },
        thickness: 1,
        color: rgb(0, 0, 0),
      });
    }
  }

  const fields: Array<[string, number, number, number]> = [
    [applicantName, 79.3, 459.2, 207.4],
    [toPdfSafeText(context.gender ?? application.gender), 343.9, 459.2, 48],
    [toPdfSafeText(context.age ?? application.age), 435.7, 459.2, 109.6],
    [titleCase(context.civilStatus ?? application.civilStatus), 111.3, 437.7, 175.5],
    [formattedDate(application.dateOfBirth), 374.2, 437.7, 171],
    [address, 153.9, 416.1, 392.8],
    [titleCase(application.placeOfBirth), 121.1, 394.5, 165.6],
    [toPdfSafeText(context.contactNumber ?? application.contactNumber), 390.3, 394.5, 151.6],
    [toPdfSafeText(context.email ?? application.emailAddress).toLowerCase(), 126.6, 373, 160.1],
    [normalizeSkeapSchoolName(titleCase(application.school)), 337.3, 373, 204.6],
    [course, 86.8, 351.4, 199.9],
    [titleCase(application.yearLevel), 368.1, 351.4, 173.8],
    [titleCase(application.fathersName), 126.4, 308.9, 160.3],
    [titleCase(application.mothersMaidenName), 428.4, 308.9, 116.9],
    [titleCase(application.fathersOccupation), 110.5, 287.3, 176.2],
    [titleCase(application.mothersOccupation), 366.6, 287.3, 178.7],
    [toPdfSafeText(application.fathersContact), 137.7, 265.9, 149.1],
    [toPdfSafeText(application.mothersContact), 393.7, 265.9, 151.6],
    [toPdfSafeText(application.totalFamilyMonthlyIncome), 205.6, 244.3, 86],
  ];
  for (const [value, placeholderX, baseline, underlineWidth] of fields) {
    drawFieldLine(firstPage, value, baseline, placeholderX, underlineWidth, regular);
  }

  const history: Array<[
    "elementary" | "highSchool" | "college" | "vocational",
    string | null | undefined,
    string | number | null | undefined,
    number,
    number,
    number,
    number,
  ]> = [
    ["elementary", application.elementarySchool, application.elementaryYearGraduated, 110.3, 250.4, 80.5, 201.7],
    ["highSchool", application.highSchool, application.highSchoolYearGraduated, 113.4, 247.3, 80.5, 180.3],
    ["college", application.college, application.collegeYearGraduated, 87, 273.6, 80.5, 158.7],
    ["vocational", application.vocational, application.vocationalYearGraduated, 105.3, 255.4, 80.5, 137.1],
  ];
  for (const [level, fallbackSchool, fallbackYear, schoolX, schoolUnderlineWidth, yearUnderlineWidth, baseline] of history) {
    drawFieldLine(
      firstPage,
      normalizeSkeapSchoolName(titleCase(toPdfSafeText(
        educationalValue(education, level, "school", fallbackSchool)
      ))),
      baseline,
      schoolX,
      schoolUnderlineWidth,
      regular
    );
    drawFieldLine(
      firstPage,
      toPdfSafeText(educationalValue(education, level, "year", fallbackYear)),
      baseline,
      463.8,
      yearUnderlineWidth,
      regular
    );
  }

  const secondPage = pdf.getPage(1);
  const signatureLineStart = 36;
  const signatureLineEnd = 287.7;
  const signatureLineY = 635.74;
  secondPage.drawRectangle({
    x: 107.96,
    y: 636.7,
    width: 107.74,
    height: 14.76,
    color: rgb(1, 1, 1),
  });
  secondPage.drawRectangle({
    x: signatureLineStart,
    y: 635.38,
    width: signatureLineEnd - signatureLineStart,
    height: 0.72,
    color: rgb(1, 1, 1),
  });
  secondPage.drawLine({
    start: { x: signatureLineStart, y: signatureLineY },
    end: { x: signatureLineEnd, y: signatureLineY },
    thickness: 0.85,
    color: rgb(0, 0, 0),
  });
  const printedName = toPdfSafeText(applicantName.toLocaleUpperCase());
  const printedNameSize = fitFontSize(printedName, regular, signatureLineEnd - signatureLineStart - 6);
  const printedNameWidth = regular.widthOfTextAtSize(printedName, printedNameSize);
  secondPage.drawText(printedName, {
    x: (signatureLineStart + signatureLineEnd - printedNameWidth) / 2,
    y: signatureLineY + 3,
    size: printedNameSize,
    font: regular,
    color: rgb(0, 0, 0),
  });

  const submissionDateX = 128.8;
  const submissionDateEndX = 277.7;
  const submissionDateLineY = 600.76;
  const submissionDate = toPdfSafeText(formattedDate(application.submittedAt));
  const submissionDateSize = fitFontSize(
    submissionDate,
    regular,
    submissionDateEndX - submissionDateX
  );
  secondPage.drawRectangle({
    x: submissionDateX,
    y: 601.8,
    width: submissionDateEndX - submissionDateX,
    height: 12.9,
    color: rgb(1, 1, 1),
  });
  secondPage.drawText(submissionDate, {
    x: submissionDateX,
    y: submissionDateLineY + 2.5,
    size: submissionDateSize,
    font: regular,
    color: rgb(0, 0, 0),
  });

  const photoBoxY = pageHeight - PHOTO_TOP - PHOTO_SIZE;
  const photoBox = {
    x: PHOTO_X,
    y: photoBoxY,
    width: PHOTO_SIZE,
    height: PHOTO_SIZE,
  };
  firstPage.drawRectangle({
    x: photoBox.x - 2,
    y: photoBox.y - 2,
    width: photoBox.width + 4,
    height: photoBox.height + 10,
    color: rgb(1, 1, 1),
  });
  if (photo) {
    const scale = Math.max(
      photoBox.width / photo.width,
      photoBox.height / photo.height,
    );
    const drawWidth = photo.width * scale;
    const drawHeight = photo.height * scale;
    const drawX = photoBox.x + (photoBox.width - drawWidth) / 2;
    const drawY = photoBox.y + (photoBox.height - drawHeight) * 0.85;

    firstPage.pushOperators(
      pushGraphicsState(),
      rectangle(photoBox.x, photoBox.y, photoBox.width, photoBox.height),
      clip(),
      endPath(),
    );
    firstPage.drawImage(photo, {
      x: drawX,
      y: drawY,
      width: drawWidth,
      height: drawHeight,
    });
    firstPage.pushOperators(popGraphicsState());
  }
  firstPage.drawRectangle({
    ...photoBox,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1,
  });
  if (!photo) {
    const placeholder = toPdfSafeText("2x2 Photo Unavailable");
    const placeholderSize = fitFontSize(placeholder, regular, photoBox.width - 12);
    const placeholderWidth = regular.widthOfTextAtSize(placeholder, placeholderSize);
    firstPage.drawText(placeholder, {
      x: photoBox.x + (photoBox.width - placeholderWidth) / 2,
      y: photoBox.y + photoBox.height / 2,
      size: placeholderSize,
      font: regular,
      color: rgb(0.35, 0.35, 0.35),
    });
  }

  const bytes = await pdf.save();
  const fallbackName = application.applicantName?.trim() || context.fullName?.trim() || applicantName;
  const fallbackParts = fallbackName.includes(",")
    ? fallbackName.split(",").map((part) => part.trim())
    : fallbackName.split(/\s+/).filter(Boolean);
  const hasCommaName = fallbackName.includes(",");
  const lastName = context.lastName || (hasCommaName ? fallbackParts[0] : fallbackParts.slice(1).join(" ")) || fallbackParts[0];
  const firstName = context.firstName || (hasCommaName ? fallbackParts[1]?.split(/\s+/)[0] : fallbackParts[0]);
  const safeFilenamePart = (value: string | undefined) =>
    (value ?? "Applicant")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "Applicant";

  return {
    bytes,
    filename: `SKEAP-Application-${safeFilenamePart(lastName)}-${safeFilenamePart(firstName)}.pdf`,
  };
}