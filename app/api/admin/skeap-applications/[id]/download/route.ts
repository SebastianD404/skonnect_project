import { NextRequest, NextResponse } from "next/server";
import { Role } from "@prisma/client";
import { ensureProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getSkeapApplicationPdfExport } from "@/lib/skeap-application-pdf-export";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json(
        { error: "Your session has expired. Please sign in again." },
        { status: 401 }
      );
    }

    const appUser = await ensureProfile(user);
    if (appUser?.role !== Role.SK_OFFICIAL && appUser?.role !== Role.SUPER_ADMIN) {
      return NextResponse.json(
        { error: "You do not have permission to download this application." },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    if (!id) {
      return NextResponse.json({ error: "Application ID is required." }, { status: 400 });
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
    console.error("Failed to generate admin SKEAP application PDF:", error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to generate application PDF.",
      },
      { status: 500 }
    );
  }
}
