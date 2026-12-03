/** HERE Geocoding & Search - Discover. Google'ın kaçırdığı şirketler için ikinci kaynak. Yalnızca sunucuda çalışır. */
import type { Place } from "./places";
import { reserveRequest } from "./usage";

const DISCOVER_URL = "https://discover.search.hereapi.com/v1/discover";

export class HereError extends Error {}

/** Anahtar yoksa HERE kullanılmaz (tarama yalnızca Google ile devam eder). */
export function hereEnabled(): boolean {
  return Boolean(process.env.HERE_API_KEY?.trim());
}

// Mağaza, telefoncu, internet kafe gibi yerler: yazılım şirketi değil.
const RETAIL = new Set([
  "600-6500-0072", // Tüketici elektroniği mağazası
  "600-6500-0073", // Cep telefonu perakendecisi
  "600-6900-0000", // Tüketim malları
  "600-6900-0096", // Özellikli ürün mağazası
  "700-7100-0134", // Telefon servisi
  "700-7400-0285", // İnternet kafe
]);
// İş/bilişim hizmeti kategorileri
const BUSINESS = /^700-(7200|7250|7400)/;
const SOFT_NAME = /yaz[ıi]l[ıi]m|bili[sş]im|bilgi\s*i[sş]lem|bilgi\s*teknoloji|software|soft\b|teknoloji|technolog|dijital|digital|veri|data|cloud|bulut/i;

interface HereItem {
  id: string;
  title: string;
  resultType?: string;
  address?: { label?: string };
  position?: { lat: number; lng: number };
  categories?: { id: string; name: string; primary?: boolean }[];
  contacts?: { phone?: { value: string }[]; www?: { value: string }[] }[];
}

export function isSoftwareLike(item: Pick<HereItem, "title" | "categories">): boolean {
  const cats = item.categories ?? [];
  if (cats.some((c) => RETAIL.has(c.id))) return false;
  return cats.some((c) => BUSINESS.test(c.id)) || SOFT_NAME.test(item.title);
}

/** HERE kaydını Google Place biçimine çevirir; böylece aynı kaydetme/eşleştirme kodu kullanılır. */
export function toPlace(item: HereItem): Place {
  const cats = item.categories ?? [];
  const primary = cats.find((c) => c.primary) ?? cats[0];
  const contact = item.contacts?.[0];
  // Adres etiketi başta şirket adını tekrar ediyor: "Ad, Sokak, ..." → "Sokak, ..."
  const label = item.address?.label ?? "";
  const address = label.startsWith(`${item.title}, `) ? label.slice(item.title.length + 2) : label;
  return {
    id: item.id.startsWith("here:") ? item.id : `here:${item.id}`,
    displayName: { text: item.title },
    formattedAddress: address || undefined,
    location: item.position ? { latitude: item.position.lat, longitude: item.position.lng } : undefined,
    websiteUri: contact?.www?.[0]?.value,
    nationalPhoneNumber: contact?.phone?.[0]?.value,
    primaryTypeDisplayName: primary ? { text: primary.name } : undefined,
  };
}

// HERE "yazılım firması" gibi uzun sorgularda çok az sonuç döndürüyor; "yazılım" ile çok daha fazla.
const GENERIC = /(?<!\p{L})(firmas[ıi]|firmalar[ıi]|firma|şirketleri|şirketi|şirket|sirketi|sirket|geliştirme|companies|company)(?!\p{L})/giu;

export function hereQuery(query: string): string {
  const q = query.replace(GENERIC, " ").replace(/\s+/g, " ").trim();
  return q.length >= 2 ? q : query.trim();
}

/** bbox = [güney, batı, kuzey, doğu]. Tek istek, en fazla 100 sonuç. */
export async function hereSearch(query: string, bbox: number[]): Promise<{ places: Place[]; dropped: number }> {
  const key = process.env.HERE_API_KEY?.trim();
  const [south, west, north, east] = bbox;
  const params = new URLSearchParams({
    in: `bbox:${west},${south},${east},${north}`,
    q: hereQuery(query),
    limit: "100",
    lang: "tr",
  });
  await reserveRequest("here");
  const res = await fetch(`${DISCOVER_URL}?${params}`, {
    headers: key ? { "X-Api-Key": key } : {},
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    let msg = await res.text();
    try {
      const j = JSON.parse(msg);
      msg = j.error_description ?? j.title ?? j.error ?? msg;
    } catch {
      /* düz metin */
    }
    if (res.status === 401 || res.status === 403) {
      throw new HereError("HERE API anahtarı geçersiz. Netlify'da HERE_API_KEY değerini kontrol et.");
    }
    throw new HereError(`HERE hatası (${res.status}): ${String(msg).slice(0, 300)}`);
  }
  const items = ((await res.json()) as { items?: HereItem[] }).items ?? [];
  const places = items.filter((i) => i.resultType === "place");
  const kept = places.filter(isSoftwareLike);
  return { places: kept.map(toPlace), dropped: places.length - kept.length };
}
