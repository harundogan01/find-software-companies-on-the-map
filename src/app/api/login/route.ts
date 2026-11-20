import { NextResponse, type NextRequest } from "next/server";
import { checkPassword, setSession } from "@/lib/auth";
import { jsonError } from "@/lib/http";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { password?: unknown };
  if (typeof body.password !== "string" || !checkPassword(body.password)) {
    await new Promise((r) => setTimeout(r, 600)); // tahmin denemelerini yavaşlat
    return jsonError("Şifre yanlış", 401);
  }
  const res = NextResponse.json({ ok: true });
  setSession(res);
  return res;
}
