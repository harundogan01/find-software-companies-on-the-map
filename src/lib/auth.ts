/** Tek kullanıcılı şifre girişi: imzalı, HttpOnly çerez. */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

const COOKIE = "ih_session";
const MAX_AGE = 60 * 60 * 24 * 90; // 90 gün

function password(): string {
  return process.env.APP_PASSWORD ?? "";
}

function secret(): string {
  // Ayrı bir anahtar verilmezse şifreden türet: şifre değişince eski oturumlar geçersiz olur.
  return process.env.SESSION_SECRET || createHash("sha256").update(`is-haritasi:${password()}`).digest("hex");
}

function sign(value: string): string {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function passwordRequired(): boolean {
  return password() !== "";
}

/** Yerelde şifre yoksa serbest; sunucuda şifre ayarlanmamışsa kapalı. */
export function isMisconfigured(): boolean {
  return !passwordRequired() && process.env.NODE_ENV === "production";
}

export function isAuthed(req: NextRequest): boolean {
  if (!passwordRequired()) return !isMisconfigured();
  const raw = req.cookies.get(COOKIE)?.value;
  if (!raw) return false;
  const [exp, sig] = raw.split(".");
  if (!exp || !sig || !safeEqual(sig, sign(exp))) return false;
  return Number(exp) > Date.now() / 1000;
}

export function checkPassword(input: string): boolean {
  const a = createHash("sha256").update(input).digest();
  const b = createHash("sha256").update(password()).digest();
  return passwordRequired() && timingSafeEqual(a, b);
}

export function setSession(res: NextResponse): void {
  const exp = String(Math.floor(Date.now() / 1000) + MAX_AGE);
  res.cookies.set(COOKIE, `${exp}.${sign(exp)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export function clearSession(res: NextResponse): void {
  res.cookies.delete(COOKIE);
}

/** API yollarının başında çağrılır: giriş yoksa 401 cevabı döner. */
export function requireAuth(req: NextRequest): NextResponse | null {
  if (isMisconfigured()) {
    return NextResponse.json({ detail: "Sunucuda APP_PASSWORD ayarlanmamış." }, { status: 503 });
  }
  if (!isAuthed(req)) return NextResponse.json({ detail: "Giriş gerekli" }, { status: 401 });
  return null;
}
