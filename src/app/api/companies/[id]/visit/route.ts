import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { markVisited } from "@/lib/companies";
import { jsonError, readId } from "@/lib/http";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const id = await readId(ctx.params);
  if (!id) return jsonError("Geçersiz kimlik", 400);
  const row = await markVisited(id);
  return row ? NextResponse.json(row) : jsonError("Şirket bulunamadı", 404);
}
