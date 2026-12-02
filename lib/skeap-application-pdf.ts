import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  clip,
  endPath,
  PageSizes,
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
import {
  getAdditionalUploadGroups,
  getCoreUploadGroups,
  getPhotoUploadGroup,
} from "@/lib/skeap-upload";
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
  enrollmentFileUrl?: string | null;
  reportCardFileUrl?: string | null;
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

function hasErrorCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

async function embedApplicantPhoto(
  pdf: PDFDocument,
  application: SkeapApplicationPdfInput,
  context: ApplicantPdfContext
): Promise<PDFImage | null> {
  const photoCandidates = Array.from(new Set([
    getPhotoUploadGroup(application.uploadedFiles)?.url,
    application.photoFileUrl,
    context.avatarUrl,
  ].flatMap((value) => typeof value === "string" && value.trim() ? [value.trim()] : [])));

  try {
    const photoAsset = await fetchProfilePhoto(photoCandidates);
    if (!photoAsset) return null;
    return photoAsset.contentType === "image/png"
      ? await pdf.embedPng(photoAsset.bytes)
      : await pdf.embedJpg(photoAsset.bytes);
  } catch (error) {
    console.warn("Unable to embed SKEAP applicant photo; generating the PDF without it.", error);
    return null;
  }
}

function applicationPdfFilename(
  application: SkeapApplicationPdfInput,
  context: ApplicantPdfContext,
  applicantName: string
) {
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

  return `SKEAP-Application-${safeFilenamePart(lastName)}-${safeFilenamePart(firstName)}.pdf`;
}

function wrapPdfText(text: string, font: PDFFont, fontSize: number, maxWidth: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    if (font.widthOfTextAtSize(line, fontSize) > maxWidth) {
      let fragment = "";
      for (const character of line) {
        if (font.widthOfTextAtSize(fragment + character, fontSize) > maxWidth && fragment) {
          lines.push(fragment);
          fragment = character;
        } else {
          fragment += character;
        }
      }
      line = fragment;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : ["N/A"];
}

function drawFallbackField(
  page: PDFPage,
  label: string,
  value: unknown,
  x: number,
  y: number,
  width: number,
  regular: PDFFont,
  bold: PDFFont,
  maxLines = 2
) {
  const labelText = toPdfSafeText(label, "");
  const valueText = toPdfSafeText(value);
  const valueSize = 9;
  const lines = wrapPdfText(valueText, regular, valueSize, width);
  const visibleLines = lines.slice(0, maxLines);
  if (lines.length > maxLines) {
    let lastLine = visibleLines[maxLines - 1] ?? "";
    while (lastLine && regular.widthOfTextAtSize(`${lastLine}...`, valueSize) > width) {
      lastLine = lastLine.slice(0, -1);
    }
    visibleLines[maxLines - 1] = `${lastLine}...`;
  }
  page.drawText(labelText.toLocaleUpperCase(), {
    x,
    y,
    size: 7.5,
    font: bold,
    color: rgb(0.35, 0.4, 0.45),
  });
  page.drawText(visibleLines.join("\n"), {
    x,
    y: y - 13,
    size: valueSize,
    lineHeight: 11,
    font: regular,
    color: rgb(0.08, 0.12, 0.18),
  });
  page.drawLine({
    start: { x, y: y - 34 },
    end: { x: x + width, y: y - 34 },
    thickness: 0.45,
    color: rgb(0.8, 0.83, 0.86),
  });
}

function drawSectionHeading(page: PDFPage, title: string, y: number, bold: PDFFont) {
  page.drawText(toPdfSafeText(title).toLocaleUpperCase(), {
    x: 42,
    y,
    size: 10,
    font: bold,
    color: rgb(0.04, 0.31, 0.37),
  });
  page.drawLine({
    start: { x: 42, y: y - 5 },
    end: { x: 553, y: y - 5 },
    thickness: 0.8,
    color: rgb(0.78, 0.83, 0.85),
  });
}

function drawCenteredText(
  page: PDFPage,
  text: string,
  y: number,
  size: number,
  font: PDFFont,
  color = rgb(0.08, 0.12, 0.18)
) {
  const safeText = toPdfSafeText(text, "");
  const fittedSize = fitFontSize(safeText, font, page.getWidth() - 84);
  const actualSize = Math.min(size, fittedSize);
  const textWidth = font.widthOfTextAtSize(safeText, actualSize);
  page.drawText(safeText, {
    x: (page.getWidth() - textWidth) / 2,
    y,
    size: actualSize,
    font,
    color,
  });
}

async function generateProgrammaticApplicationPdf(
  application: SkeapApplicationPdfInput,
  context: ApplicantPdfContext
) {
  const pdf = await PDFDocument.create();
  pdf.setTitle("SKEAP Application Form");
  pdf.setAuthor("Sangguniang Kabataan of Barangay Pico");
  pdf.setSubject("Educational Assistance Program application");

  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const applicantName = deriveApplicantName(application, context);
  const firstPage = pdf.addPage(PageSizes.A4);
  const officialHeader = [
    "Republic of the Philippines",
    "Province of Benguet",
    "Municipality of La Trinidad",
    "BARANGAY PICO",
    "OFFICE OF THE SANGGUNIANG KABATAAN",
  ];
  officialHeader.forEach((line, index) => {
    drawCenteredText(firstPage, line, 807 - index * 13, index === 4 ? 9 : 9.5, index === 4 ? bold : regular);
  });
  drawCenteredText(firstPage, "SKEAP APPLICATION FORM", 727, 14, bold);
  drawCenteredText(firstPage, "Educational Assistance Program", 711, 9, regular, rgb(0.35, 0.4, 0.45));
  drawSectionHeading(firstPage, "Applicant Information", 697, bold);

  const photo = await embedApplicantPhoto(pdf, application, context);
  const photoBox = { x: 409, y: 536, width: 144, height: 144 };
  firstPage.drawRectangle({
    ...photoBox,
    borderColor: rgb(0.45, 0.5, 0.54),
    borderWidth: 0.8,
  });
  if (photo) {
    const scale = Math.min(photoBox.width / photo.width, photoBox.height / photo.height);
    const width = photo.width * scale;
    const height = photo.height * scale;
    firstPage.drawImage(photo, {
      x: photoBox.x + (photoBox.width - width) / 2,
      y: photoBox.y + (photoBox.height - height) / 2,
      width,
      height,
    });
  } else {
    drawCenteredText(firstPage, "2x2 Photo Unavailable", photoBox.y + 42, 8, regular, rgb(0.4, 0.43, 0.46));
  }
  drawCenteredText(firstPage, "2x2 ID Picture", photoBox.y - 13, 7.5, regular, rgb(0.4, 0.43, 0.46));

  drawFallbackField(firstPage, "Full Name", applicantName, 42, 669, 350, regular, bold);
  drawFallbackField(firstPage, "Email", context.email ?? application.emailAddress, 42, 630, 350, regular, bold);
  drawFallbackField(firstPage, "Contact Number", context.contactNumber ?? application.contactNumber, 42, 591, 160, regular, bold);
  drawFallbackField(firstPage, "Date of Birth", formattedDate(application.dateOfBirth), 212, 591, 180, regular, bold);
  drawFallbackField(firstPage, "Age", context.age ?? application.age, 42, 552, 90, regular, bold);
  drawFallbackField(firstPage, "Gender", context.gender ?? application.gender, 142, 552, 120, regular, bold);
  drawFallbackField(firstPage, "Civil Status", context.civilStatus ?? application.civilStatus, 272, 552, 120, regular, bold);

  const formattedAddress = formatSkeapPermanentAddress({
    sitio: context.address?.sitio,
    barangay: context.address?.barangay,
    municipality: context.address?.municipality,
    province: context.address?.province,
    addressLine: context.address?.addressLine,
  }, application.permanentAddress);
  drawFallbackField(
    firstPage,
    "Permanent Address",
    formattedAddress === "Not specified" ? "N/A" : formattedAddress,
    42,
    498,
    511,
    regular,
    bold,
    2
  );
  drawFallbackField(firstPage, "Place of Birth", application.placeOfBirth, 42, 451, 511, regular, bold);
  drawSectionHeading(firstPage, "Education", 399, bold);
  drawFallbackField(firstPage, "School", normalizeSkeapSchoolName(application.school ?? "N/A"), 42, 375, 300, regular, bold);
  drawFallbackField(firstPage, "Education Level", application.educationLevel, 352, 375, 201, regular, bold);
  drawFallbackField(firstPage, "Course", application.currentCourse, 42, 336, 300, regular, bold);
  drawFallbackField(firstPage, "Year Level", application.yearLevel, 352, 336, 201, regular, bold);
  firstPage.drawText(`Submitted: ${toPdfSafeText(formattedDate(application.submittedAt))}`, {
    x: 42,
    y: 278,
    size: 8,
    font: regular,
    color: rgb(0.35, 0.4, 0.45),
  });

  const secondPage = pdf.addPage(PageSizes.A4);
  drawCenteredText(secondPage, "SKEAP APPLICATION FORM - CONTINUED", 807, 12, bold);
  drawSectionHeading(secondPage, "Family Background", 775, bold);
  drawFallbackField(secondPage, "Father's Name", application.fathersName, 42, 750, 250, regular, bold);
  drawFallbackField(secondPage, "Father's Occupation", application.fathersOccupation, 303, 750, 250, regular, bold);
  drawFallbackField(secondPage, "Father's Contact", application.fathersContact, 42, 711, 250, regular, bold);
  drawFallbackField(secondPage, "Mother's Name", application.mothersMaidenName, 303, 711, 250, regular, bold);
  drawFallbackField(secondPage, "Mother's Occupation", application.mothersOccupation, 42, 672, 250, regular, bold);
  drawFallbackField(secondPage, "Mother's Contact", application.mothersContact, 303, 672, 250, regular, bold);
  drawFallbackField(secondPage, "Total Family Monthly Income", application.totalFamilyMonthlyIncome, 42, 633, 250, regular, bold);
  drawFallbackField(secondPage, "Number of Dependents", application.numberOfDependents, 303, 633, 250, regular, bold);
  drawFallbackField(
    secondPage,
    "Registered Voter",
    checkedStatus(application.registeredVoter, context.registeredNationalVoter) === null
      ? "N/A"
      : checkedStatus(application.registeredVoter, context.registeredNationalVoter) ? "Yes" : "No",
    42,
    594,
    250,
    regular,
    bold
  );
  drawFallbackField(
    secondPage,
    "Parent / Guardian Registered Voter",
    application.parentGuardianRegisteredVoter === null || application.parentGuardianRegisteredVoter === undefined
      ? "N/A"
      : application.parentGuardianRegisteredVoter ? "Yes" : "No",
    303,
    594,
    250,
    regular,
    bold
  );
  drawSectionHeading(secondPage, "Educational Background", 550, bold);

  const education = parseEducationalBackground(application.schoolHistory ?? application.educationalBackground);
  const history: Array<[
    "elementary" | "highSchool" | "college" | "vocational",
    string | null | undefined,
    string | number | null | undefined,
    string,
  ]> = [
    ["elementary", application.elementarySchool, application.elementaryYearGraduated, "Elementary"],
    ["highSchool", application.highSchool, application.highSchoolYearGraduated, "High School"],
    ["college", application.college, application.collegeYearGraduated, "College"],
    ["vocational", application.vocational, application.vocationalYearGraduated, "Vocational"],
  ];
  history.forEach(([level, fallbackSchool, fallbackYear, label], index) => {
    const y = 525 - index * 35;
    drawFallbackField(
      secondPage,
      `${label} School`,
      normalizeSkeapSchoolName(toPdfSafeText(educationalValue(education, level, "school", fallbackSchool))),
      42,
      y,
      380,
      regular,
      bold
    );
    drawFallbackField(
      secondPage,
      "Year Graduated",
      educationalValue(education, level, "year", fallbackYear),
      432,
      y,
      121,
      regular,
      bold
    );
  });

  drawSectionHeading(secondPage, "Submitted Documents", 375, bold);
  const coreUploads = getCoreUploadGroups(application.uploadedFiles).map((group) => {
    if (group.key === "enrollmentCertificate" && !group.url && application.enrollmentFileUrl) {
      return { ...group, url: application.enrollmentFileUrl };
    }
    if (group.key === "gradeReport" && !group.url && application.reportCardFileUrl) {
      return { ...group, url: application.reportCardFileUrl };
    }
    return group;
  });
  const photoUpload = getPhotoUploadGroup(application.uploadedFiles);
  const uploads = [
    ...coreUploads,
    ...(photoUpload ? [photoUpload] : []),
    ...getAdditionalUploadGroups(application.uploadedFiles),
  ];
  uploads.slice(0, 12).forEach((upload, index) => {
    const status = upload.url ? "Submitted" : "Not submitted";
    secondPage.drawText(`[${upload.url ? "x" : " "}] ${toPdfSafeText(upload.label)}: ${status}`, {
      x: 48,
      y: 351 - index * 15,
      size: 8.5,
      font: regular,
      color: rgb(0.12, 0.16, 0.2),
    });
  });

  secondPage.drawLine({
    start: { x: 42, y: 117 },
    end: { x: 280, y: 117 },
    thickness: 0.7,
    color: rgb(0.15, 0.18, 0.2),
  });
  secondPage.drawLine({
    start: { x: 315, y: 117 },
    end: { x: 553, y: 117 },
    thickness: 0.7,
    color: rgb(0.15, 0.18, 0.2),
  });
  secondPage.drawText(toPdfSafeText(applicantName.toLocaleUpperCase()), {
    x: 42,
    y: 101,
    size: fitFontSize(toPdfSafeText(applicantName.toLocaleUpperCase()), regular, 238),
    font: regular,
    color: rgb(0.08, 0.12, 0.18),
  });
  secondPage.drawText("Signature over Printed Name of Applicant", {
    x: 42,
    y: 86,
    size: 7,
    font: regular,
    color: rgb(0.45, 0.48, 0.5),
  });
  secondPage.drawText("Signature over Printed Name of SK Official", {
    x: 315,
    y: 86,
    size: 7,
    font: regular,
    color: rgb(0.45, 0.48, 0.5),
  });
  secondPage.drawText("Barangay Ordinance No. 01", {
    x: 42,
    y: 58,
    size: 7,
    font: regular,
    color: rgb(0.45, 0.48, 0.5),
  });

  return {
    bytes: await pdf.save(),
    filename: applicationPdfFilename(application, context, applicantName),
  };
}

export async function generateSkeapApplicationPdf(
  application: SkeapApplicationPdfInput,
  context: ApplicantPdfContext = {}
) {
  let templateBytes: Uint8Array;
  try {
    await access(TEMPLATE_PATH);
    templateBytes = await readFile(TEMPLATE_PATH);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      return generateProgrammaticApplicationPdf(application, context);
    }
    throw error;
  }
  const pdf = await PDFDocument.load(templateBytes);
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