import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { checkSite } from "@/lib/career";
import { getCompany, saveCareer } from "@/lib/companies";
import { jsonError, readId } from "@/lib/http";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const id = await readId(ctx.params);
  if (!id) return jsonError("Geçersiz kimlik", 400);
  const company = await getCompany(id);
  if (!company) return jsonError("Şirket bulunamadı", 404);
  const result = await checkSite(company.website);
  return NextResponse.json(await saveCareer(id, result));
}
