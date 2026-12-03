/** TomTom Orbis Places. Yazılım kategorisindeki şirketleri alandan doğrudan çeker. Yalnızca sunucuda çalışır. */
import type { Place } from "./places";
import { reserveRequest } from "./usage";

const BASE = "https://api.tomtom.com/maps/orbis/places";
const SOFTWARE = 9352005; // company / computer software
// Adı yazılımı çağrıştırırsa tutulan genel şirket kategorileri
const GENERIC_COMPANY = new Set([9352, 9352039, 9352003]); // company, company/services, advertising/marketing
const SOFT_NAME = /yaz[ıi]l[ıi]m|bili[sş]im|bilgi\s*(i[sş]lem|teknoloji|sistem)|software|soft\b|teknoloji|technolog|tech\b|dijital|digital|veri|data|cloud|bulut/i;
const MAX_PAGES = 3; // kategori araması: en fazla 300 şirket

export class TomTomError extends Error {}

export function tomtomEnabled(): boolean {
  return Boolean(process.env.TOMTOM_API_KEY?.trim());
}

interface TomTomItem {
  type: string;
  id: string;
  poi?: { name: string; phone?: string; url?: string; categorySet?: { id: number }[]; categories?: string[] };
  address?: { freeformAddress?: string };
  position?: { lat: number; lon: number };
}

export function isSoftwareLike(item: Pick<TomTomItem, "poi">): boolean {
  const ids = item.poi?.categorySet?.map((c) => c.id) ?? [];
  if (ids.includes(SOFTWARE)) return true;
  return ids.some((id) => GENERIC_COMPANY.has(id)) && SOFT_NAME.test(item.poi?.name ?? "");
}

export function toPlace(item: TomTomItem): Place {
  const poi = item.poi!;
  const url = poi.url?.trim();
  const isSoftware = poi.categorySet?.some((c) => c.id === SOFTWARE);
  return {
    id: `tomtom:${item.id}`,
    displayName: { text: poi.name },
    formattedAddress: item.address?.freeformAddress,
    location: item.position ? { latitude: item.position.lat, longitude: item.position.lon } : undefined,
    websiteUri: url ? (/^https?:\/\//i.test(url) ? url : `http://${url}`) : undefined,
    nationalPhoneNumber: poi.phone,
    primaryTypeDisplayName: { text: isSoftware ? "Yazılım şirketi" : "Şirket" },
  };
}

async function call(path: string, params: Record<string, string>): Promise<{ results: TomTomItem[]; total: number }> {
  const key = process.env.TOMTOM_API_KEY?.trim();
  await reserveRequest("tomtom");
  const qs = new URLSearchParams({ apiVersion: "1", language: "tr-TR", countrySet: "TR", limit: "100", ...params });
  const res = await fetch(`${BASE}/${path}?${qs}`, {
    headers: { "TomTom-Api-Version": "1", ...(key ? { "TomTom-Api-Key": key } : {}) },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    let msg = await res.text();
    try {
      const j = JSON.parse(msg);
      msg = j.detailedError?.message ?? j.errorText ?? msg;
    } catch {
      /* düz metin */
    }
    if (res.status === 401 || res.status === 403) {
      throw new TomTomError("TomTom API anahtarı geçersiz. Netlify'da TOMTOM_API_KEY değerini kontrol et.");
    }
    throw new TomTomError(`TomTom hatası (${res.status}): ${String(msg).slice(0, 300)}`);
  }
  const j = (await res.json()) as { results?: TomTomItem[]; summary?: { totalResults?: number } };
  return { results: j.results ?? [], total: j.summary?.totalResults ?? 0 };
}

/**
 * bbox = [güney, batı, kuzey, doğu].
 * 1) Alandaki tüm "bilgisayar yazılımı" şirketleri (sorgudan bağımsız, sayfalı)
 * 2) Sorgu metniyle arama (adı yazılım çağrıştıran genel şirketler için)
 */
export async function tomtomSearch(query: string, bbox: number[]): Promise<{ places: Place[]; dropped: number }> {
  const [s, w, n, e] = bbox;
  const lat = (s + n) / 2;
  const lon = (w + e) / 2;
  // Kutunun köşesine kadar uzanan daire (metre)
  const radius = Math.ceil(Math.hypot((n - s) * 111_320, (e - w) * 111_320 * Math.cos((lat * Math.PI) / 180)) / 2);

  const category = (async () => {
    const all: TomTomItem[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await call("nearbySearch/.json", {
        lat: String(lat), lon: String(lon), radius: String(Math.min(radius, 50_000)),
        categorySet: String(SOFTWARE), ofs: String(page * 100),
      });
      all.push(...r.results);
      if (r.results.length < 100 || all.length >= r.total) break;
    }
    return all;
  })();
  const text = call(`search/${encodeURIComponent(query)}.json`, { topLeft: `${n},${w}`, btmRight: `${s},${e}` }).then((r) => r.results);

  const [a, b] = await Promise.all([category, text]);
  const seen = new Set<string>();
  const inBox = (i: TomTomItem) =>
    i.position != null && i.position.lat >= s && i.position.lat <= n && i.position.lon >= w && i.position.lon <= e;
  const pois = [...a, ...b].filter((i) => i.type === "POI" && i.poi && inBox(i) && !seen.has(i.id) && seen.add(i.id));
  const kept = pois.filter(isSoftwareLike);
  return { places: kept.map(toPlace), dropped: pois.length - kept.length };
}
