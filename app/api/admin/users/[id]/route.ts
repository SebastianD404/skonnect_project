import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { ensureProfile } from "@/lib/auth";
import { deleteUserCompletely } from "@/lib/delete-user";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const supabase = await createClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();
    if (!authUser) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const actor = await ensureProfile(authUser);
    if (!actor || actor.role !== Role.SUPER_ADMIN) {
      return NextResponse.json({ error: "Only SUPER_ADMIN can delete accounts." }, { status: 403 });
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: "User id is required." }, { status: 400 });
    }
    if (id === actor.id || id === authUser.id) {
      return NextResponse.json({ error: "You cannot delete your own account." }, { status: 400 });
    }

    const target = await prisma.user.findFirst({
      where: { OR: [{ id }, { authId: id }] },
      select: { id: true, authId: true },
    });
    if (target && (target.id === actor.id || target.authId === authUser.id)) {
      return NextResponse.json({ error: "You cannot delete your own account." }, { status: 400 });
    }

    const result = await deleteUserCompletely(id);
    if (!result.authUserDeleted && result.databaseRowsDeleted === 0) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    for (const path of [
      "/admin/dashboard",
      "/admin/kk-profiling",
      "/admin/skeap-waitlist",
      "/admin/skeap-grantees",
      "/admin/reports",
      "/system-admin/users",
    ]) {
      revalidatePath(path);
    }

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error("Could not completely delete user account.", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Account deletion failed." },
      { status: 500 },
    );
  }
}
