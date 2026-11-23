import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { generateSkeapApplicationPdf } from "@/lib/skeap-application-pdf";

describe("SKEAP application PDF", () => {
  it("generates a print-ready form containing the existing application fields", async () => {
    const output = await generateSkeapApplicationPdf(
      {
        applicantName: "Juan Dela Cruz",
        gender: "Male",
        age: 20,
        civilStatus: "Single",
        registeredVoter: true,
        permanentAddress: "Pico, La Trinidad, Benguet",
        dateOfBirth: "2006-01-02",
        placeOfBirth: "Baguio City",
        contactNumber: "09170000000",
        emailAddress: "juan@example.com",
        school: "Benguet State University",
        educationLevel: "College",
        yearLevel: "Second Year",
        currentCourse: "Information Technology",
        fathersName: "Pedro Dela Cruz",
        fathersOccupation: "Farmer",
        fathersContact: "09171111111",
        mothersMaidenName: "Maria Santos",
        mothersOccupation: "Vendor",
        mothersContact: "09172222222",
        totalFamilyMonthlyIncome: "15000",
        educationalBackground: {
          elementary: { school: "Pico Elementary School", year: "2016" },
          highSchool: { school: "La Trinidad National High School", year: "2020" },
          college: { school: "Benguet National High School (benhs) – Main", year: "2024" },
          vocational: { school: "Technical School", year: "2022" },
        },
        submittedAt: "2025-08-15T00:00:00.000Z",
      },
      {
        firstName: "Juan",
        lastName: "Dela Cruz",
        fullName: "Juan Dela Cruz",
      }
    );

    expect(output.filename).toBe("SKEAP-Application-Dela-Cruz-Juan.pdf");
    expect(Buffer.from(output.bytes).subarray(0, 5).toString("ascii")).toBe("%PDF-");
    const pdf = await PDFDocument.load(output.bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(595.32, 1);
    expect(pdf.getPage(0).getHeight()).toBeCloseTo(841.92, 1);

    const loaded = await getDocument({ data: new Uint8Array(output.bytes) }).promise;
    const pageContents = await Promise.all(
      Array.from({ length: loaded.numPages }, async (_, index) => {
        return (await loaded.getPage(index + 1)).getTextContent();
      })
    );
    const pageText = pageContents.map((content) =>
      content.items
        .flatMap((item) => "str" in item ? [item.str] : [])
        .join(" ")
    );
    const text = pageText
      .join(" ")
      .replace(/\s+/g, " ")
      .toUpperCase()
      .replace(/\b([A-Z])\s+([A-Z])/g, "$1$2");

    for (const value of [
      "Sangguniang Kabataan",
      "Educational Assistance Program",
      "APPLICATION FORM",
      "PERSONAL INFORMATION",
      "FAMILY BACKGROUND",
      "EDUCATIONAL BACKGROUND",
      "Juan Dela Cruz",
      "Pedro Dela Cruz",
      "Maria Santos",
      "15000",
      "Pico Elementary School",
      "La Trinidad National High School",
      "Benguet National High School (benhs) - Main",
      "Technical School",
      "Registered voter",
      "Signature over Printed Name of Applicant",
      "Signature over Printed Name of SK Official",
      "Barangay Ordinance No. 01",
    ]) {
      expect(text).toContain(value.toUpperCase());
    }
    const pageOneName = pageContents[0].items.find(
      (item) => "str" in item && item.str === "Juan Dela Cruz"
    );
    expect(pageOneName && "str" in pageOneName ? pageOneName.transform[5] : NaN).toBeCloseTo(459.19, 1);
    const pageTwoName = pageContents[1].items.find(
      (item) => "str" in item && item.str === "JUAN DELA CRUZ"
    );
    expect(pageTwoName && "str" in pageTwoName ? pageTwoName.transform[5] : NaN).toBeCloseTo(638.74, 1);
    const applicantNameCenter = pageTwoName && "str" in pageTwoName
      ? pageTwoName.transform[4] + pageTwoName.width / 2
      : NaN;
    expect(applicantNameCenter).toBeGreaterThan(161.5);
    expect(applicantNameCenter).toBeLessThan(162.5);
    const submissionDate = pageContents[1].items.find(
      (item) => "str" in item && item.str === "August 15, 2025"
    );
    expect(submissionDate && "str" in submissionDate ? submissionDate.transform[5] : NaN).toBeCloseTo(603.26, 1);
    await loaded.destroy();
  });

  it("sanitizes applicant names for the download filename", async () => {
    const output = await generateSkeapApplicationPdf(
      { applicantName: "Élodie O'Neil" },
      { firstName: "Élodie", lastName: "O'Neil" }
    );

    expect(output.filename).toBe("SKEAP-Application-O-Neil-Elodie.pdf");
  });
});
