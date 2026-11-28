export const PHYSICAL_CROSS_MATCHING_TITLE = "Physical Document Cross-Matching Required";
export const UPDATED_PHYSICAL_CROSS_MATCHING_TITLE = "Updated Physical Cross-Matching Deadline";

export function formatPhysicalVerificationDeadline(value: Date | string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    dateStyle: "long",
    timeStyle: "short",
  }).format(typeof value === "string" ? new Date(value) : value);
}

export function buildPhysicalVerificationNoticeBody(deadline: Date | string) {
  const formattedDeadline = formatPhysicalVerificationDeadline(deadline);
  return `Your online documents have passed initial screening. The deadline for physical cross-matching is ${formattedDeadline} PHT. Please take note that you must bring your physical original / Certified True Copy (CTC) documents to the Barangay Pico Hall to serve as the final checking of documents before being granted as a SKEAP Scholar.`;
}
