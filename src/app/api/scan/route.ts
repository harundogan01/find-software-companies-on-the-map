import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { logScan, upsertPlaces } from "@/lib/companies";
import { jsonError } from "@/lib/http";
import { PlacesError, searchPage } from "@/lib/places";
import { LimitReachedError, usageStats } from "@/lib/usage";

/**
 * Tek sayfa (en fazla 20 sonuç = 1 istek) tarar. Sonraki sayfa için arayüz
 * nextPageToken ile tekrar çağırır; böylece her çağrı fonksiyon süre sınırına sığar.
 */
export async function POST(req: NextRequest) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => ({}))) as { query?: unknown; bbox?: unknown; pageToken?: unknown };
  const query = typeof body.query === "string" ? body.query.trim() : "";
  const bbox = Array.isArray(body.bbox) ? body.bbox.map(Number) : [];
  const pageToken = typeof body.pageToken === "string" ? body.pageToken : null;
  if (query.length < 2 || query.length > 120) return jsonError("Arama metni 2-120 karakter olmalı", 400);
  if (bbox.length !== 4 || bbox.some((n) => !Number.isFinite(n)) || !(bbox[0] < bbox[2] && bbox[1] < bbox[3])) {
    return jsonError("Alan hatalı", 400);
  }

  try {
    const page = await searchPage(query, bbox, pageToken);
    const { found, newIds } = await upsertPlaces(page.places ?? []);
    await logScan(query, bbox, found, newIds.length);
    return NextResponse.json({
      requests: 1,
      found,
      new: newIds.length,
      known: found - newIds.length,
      nextPageToken: page.nextPageToken ?? null,
      usage: await usageStats(),
    });
  } catch (err) {
    if (err instanceof LimitReachedError) return jsonError(err.message, 429);
    if (err instanceof PlacesError) return jsonError(err.message, 502);
    if (err instanceof Error && err.name === "TimeoutError") return jsonError("Google zamanında cevap vermedi, tekrar dene.", 504);
    throw err;
  }
}
