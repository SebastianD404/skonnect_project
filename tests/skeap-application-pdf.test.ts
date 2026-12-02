import { afterEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { generateSkeapApplicationPdf } from "@/lib/skeap-application-pdf";

afterEach(() => {
  vi.unstubAllGlobals();
});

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
        uploadedFiles: {
          birthCertificate: {
            url: "https://project.supabase.co/storage/birth-certificate.pdf",
            name: "Birth Certificate.pdf",
          },
        },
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
      "Republic of the Philippines",
      "Province of Benguet",
      "Municipality of La Trinidad",
      "Barangay Pico",
      "Sangguniang Kabataan",
      "Educational Assistance Program",
      "APPLICATION FORM",
      "Personal Information",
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
    expect(text).toContain("AUGUST 15, 2025");
    await loaded.destroy();
  });

  it("sanitizes applicant names for the download filename", async () => {
    const output = await generateSkeapApplicationPdf(
      { applicantName: "Élodie O'Neil" },
      { firstName: "Élodie", lastName: "O'Neil" }
    );

    expect(output.filename).toBe("SKEAP-Application-O-Neil-Elodie.pdf");
  });

  it("generates a valid PDF for null fields and unsupported text characters", async () => {
    const output = await generateSkeapApplicationPdf(
      {
        applicantName: null,
        gender: null,
        age: null,
        civilStatus: null,
        permanentAddress: null,
        dateOfBirth: null,
        placeOfBirth: null,
        contactNumber: null,
        emailAddress: null,
        school: null,
        educationLevel: "Basic Ed",
        yearLevel: null,
        currentCourse: "High School — General Curriculum",
        fathersName: null,
        fathersOccupation: null,
        fathersContact: null,
        mothersMaidenName: null,
        mothersOccupation: null,
        mothersContact: null,
        totalFamilyMonthlyIncome: null,
        schoolHistory: {
          elementary: { school: null, year: null },
          highSchool: { school: "Benguet High • School", year: null },
          college: { school: null, year: null },
          vocational: { school: null, year: null },
        },
        submittedAt: null,
        photoFileUrl: null,
      },
      {
        fullName: null,
        gender: "Female — ‘Applicant’",
        age: null,
        address: { addressLine: "Pico • La Trinidad ₱" },
      }
    );

    const pdf = await PDFDocument.load(output.bytes);
    expect(pdf.getPageCount()).toBe(2);
    const loaded = await getDocument({ data: new Uint8Array(output.bytes) }).promise;
    const pageText = await Promise.all(
      Array.from({ length: loaded.numPages }, async (_, index) => {
        const textContent = await (await loaded.getPage(index + 1)).getTextContent();
        return textContent.items
          .flatMap((item) => "str" in item ? [item.str] : [])
          .join(" ");
      })
    );
    const text = pageText.join(" ");
    expect(text).toContain("2x2 Photo Unavailable");
    expect(text).toContain("Benguet High | School");
    expect(text).toContain("Female - 'Applicant'");
    expect(text).not.toContain("₱");
    await loaded.destroy();
  });

  it("keeps generating when the profile photo has an unsupported content type", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => "image/webp" },
      arrayBuffer: vi.fn(),
    }));

    const output = await generateSkeapApplicationPdf(
      { photoFileUrl: "https://project.supabase.co/storage/photo.webp" },
      {}
    );

    const loaded = await getDocument({ data: new Uint8Array(output.bytes) }).promise;
    const textContent = await (await loaded.getPage(1)).getTextContent();
    const text = textContent.items
      .flatMap((item) => "str" in item ? [item.str] : [])
      .join(" ");
    expect(text).toContain("2x2 Photo Unavailable");
    await loaded.destroy();
  });

  it("keeps generating when an uploaded photo cannot be decoded", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => "image/jpeg" },
      arrayBuffer: async () => new Uint8Array([0, 1, 2]).buffer,
    }));

    const output = await generateSkeapApplicationPdf(
      { photoFileUrl: "https://project.supabase.co/storage/broken.jpg" },
      {}
    );

    expect(Buffer.from(output.bytes).subarray(0, 5).toString("ascii")).toBe("%PDF-");
    const loaded = await getDocument({ data: new Uint8Array(output.bytes) }).promise;
    const textContent = await (await loaded.getPage(1)).getTextContent();
    const text = textContent.items
      .flatMap((item) => "str" in item ? [item.str] : [])
      .join(" ");
    expect(text).toContain("2x2 Photo Unavailable");
    await loaded.destroy();
  });
});
