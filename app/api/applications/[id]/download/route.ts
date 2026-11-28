import { NextRequest, NextResponse } from "next/server";
import { getSkeapApplicationPdfExport } from "@/lib/skeap-application-pdf-export";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    if (!id) {
      return NextResponse.json({ error: "Missing or invalid application ID" }, { status: 400 });
    }

    const output = await getSkeapApplicationPdfExport(id);
    if (!output) {
      return NextResponse.json({ error: "Application not found" }, { status: 404 });
    }

    const pdfBytes = Buffer.from(output.bytes);
    if (pdfBytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
      return NextResponse.json(
        { error: "The generated application file is not a valid PDF. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        filename: output.filename,
        pdfBase64: pdfBytes.toString("base64"),
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (error) {
    console.error("Failed to generate SKEAP application PDF:", error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to generate application PDF.",
      },
      { status: 500 }
    );
  }
}
