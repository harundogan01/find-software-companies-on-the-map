import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { updateCompany } from "@/lib/companies";
import { jsonError, readId } from "@/lib/http";
import { STATUSES, type Status } from "@/lib/types";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const id = await readId(ctx.params);
  if (!id) return jsonError("Geçersiz kimlik", 400);
  const body = (await req.json().catch(() => ({}))) as { status?: unknown; note?: unknown };
  const patch: { status?: Status; note?: string } = {};
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status as Status)) return jsonError("Geçersiz durum", 400);
    patch.status = body.status as Status;
  }
  if (body.note !== undefined) {
    if (typeof body.note !== "string" || body.note.length > 2000) return jsonError("Not en fazla 2000 karakter", 400);
    patch.note = body.note;
  }
  const row = await updateCompany(id, patch);
  return row ? NextResponse.json(row) : jsonError("Şirket bulunamadı", 404);
}
