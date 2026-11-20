import { NextResponse } from "next/server";
import { clearSession } from "@/lib/auth";

export function POST() {
  const res = NextResponse.json({ ok: true });
  clearSession(res);
  return res;
}
