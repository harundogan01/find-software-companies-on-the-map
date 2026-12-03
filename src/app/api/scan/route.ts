import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { logScan, recentScan, upsertPlaces } from "@/lib/companies";
import { HereError, hereEnabled, hereSearch } from "@/lib/here";
import { jsonError } from "@/lib/http";
import { PlacesError, searchPage, type Place } from "@/lib/places";
import { TomTomError, tomtomEnabled, tomtomSearch } from "@/lib/tomtom";
import type { ScanResult } from "@/lib/types";
import { LimitReachedError, usageStats } from "@/lib/usage";

const CACHE_DAYS = 30;

function message(err: unknown): string {
  if (err instanceof LimitReachedError || err instanceof PlacesError || err instanceof HereError || err instanceof TomTomError) {
    return err.message;
  }
  if (err instanceof Error && err.name === "TimeoutError") return "Zamanında cevap gelmedi, tekrar dene.";
  throw err;
}

type Extra = { key: "tomtom" | "here"; run: () => Promise<{ places: Place[]; dropped: number }> };

/**
 * Tek sayfa (en fazla 20 Google sonucu = 1 istek) tarar. Sonraki sayfa için arayüz
 * nextPageToken ile tekrar çağırır; böylece her çağrı fonksiyon süre sınırına sığar.
 * İlk sayfada TomTom ve HERE de aynı anda sorgulanır.
 */
export async function POST(req: NextRequest) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => ({}))) as { query?: unknown; bbox?: unknown; pageToken?: unknown; force?: unknown };
  const query = typeof body.query === "string" ? body.query.trim() : "";
  const bbox = Array.isArray(body.bbox) ? body.bbox.map(Number) : [];
  const pageToken = typeof body.pageToken === "string" ? body.pageToken : null;
  if (query.length < 2 || query.length > 120) return jsonError("Arama metni 2-120 karakter olmalı", 400);
  if (bbox.length !== 4 || bbox.some((n) => !Number.isFinite(n)) || !(bbox[0] < bbox[2] && bbox[1] < bbox[3])) {
    return jsonError("Alan hatalı", 400);
  }

  const firstPage = !pageToken;
  if (firstPage && body.force !== true) {
    const prev = await recentScan(query, bbox, CACHE_DAYS);
    if (prev) {
      const days = Math.floor((Date.now() - Date.parse(prev.scannedAt)) / 86_400_000);
      const result: ScanResult = {
        requests: 0, found: 0, new: 0, known: 0, nextPageToken: null,
        usage: await usageStats(), cached: { scannedAt: prev.scannedAt, days },
      };
      return NextResponse.json(result);
    }
  }

  // Sıra önemli: önce kaydedilen kaynağın kimliği/bilgisi esas alınır (Google > TomTom > HERE).
  const extras: Extra[] = [];
  if (firstPage && tomtomEnabled()) extras.push({ key: "tomtom", run: () => tomtomSearch(query, bbox) });
  if (firstPage && hereEnabled()) extras.push({ key: "here", run: () => hereSearch(query, bbox) });

  const [g, ...rest] = await Promise.allSettled([searchPage(query, bbox, pageToken), ...extras.map((x) => x.run())]);

  if (g.status === "rejected" && rest.every((r) => r.status === "rejected")) {
    const err = g.reason;
    if (err instanceof LimitReachedError) return jsonError(err.message, 429);
    if (err instanceof PlacesError) return jsonError(err.message, 502);
    if (err instanceof Error && err.name === "TimeoutError") return jsonError("Google zamanında cevap vermedi, tekrar dene.", 504);
    throw err;
  }

  const result: ScanResult = { requests: 0, found: 0, new: 0, known: 0, nextPageToken: null, usage: null! };

  if (g.status === "fulfilled") {
    const { found, newIds } = await upsertPlaces(g.value.places ?? []);
    Object.assign(result, { requests: 1, found, new: newIds.length, known: found - newIds.length });
    result.nextPageToken = g.value.nextPageToken ?? null;
    await logScan(query, bbox, found, newIds.length);
  } else {
    // Tarama kaydı tutulmaz: alan sonra Google ile yine taranabilsin
    result.warning = message(g.reason);
  }

  for (const [i, x] of extras.entries()) {
    const r = rest[i];
    if (r.status === "fulfilled") {
      // Google'la (ya da önceki kaynakla) aynı olanlar "yeni" sayılmaz
      const { found, newIds } = await upsertPlaces(r.value.places);
      result[x.key] = { found, new: newIds.length, dropped: r.value.dropped };
    } else {
      result[x.key] = { error: message(r.reason) };
    }
  }

  result.usage = await usageStats();
  return NextResponse.json(result);
}
