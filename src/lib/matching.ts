/** Aynı şirketi farklı kaynaklarda tanımak için yardımcılar. */

const TR_MAP: Record<string, string> = {
  ı: "i", İ: "i", ş: "s", Ş: "s", ğ: "g", Ğ: "g", ü: "u", Ü: "u", ö: "o", Ö: "o", ç: "c", Ç: "c",
};

/** İsim karşılaştırmasında ayırt edici olmayan genel kelimeler. */
const STOP = new Set([
  "yazilim", "bilisim", "teknoloji", "teknolojileri", "teknolojisi", "as", "ltd", "sti",
  "tic", "san", "ve", "hizmetleri", "bilgi", "sirketi", "anonim", "limited", "software",
  "technology", "technologies", "tech", "web", "tasarim", "danismanlik", "cozumleri",
  "sistemleri", "bilgisayar", "istanbul", "genel", "mudurlugu", "a", "s", "inc", "co",
  "solutions", "digital", "dijital", "ajans", "ajansi", "sube", "subesi", "merkez",
]);

/** Birçok şirketin ortak kullandığı alan adları: eşleştirmede kullanılmaz. */
const GENERIC_DOMAINS = [
  "instagram.com", "facebook.com", "linkedin.com", "twitter.com", "x.com", "linktr.ee",
  "sites.google.com", "business.site", "wa.me", "youtube.com", "google.com", "goo.gl",
  "bit.ly", "wixsite.com", "blogspot.com", "github.io", "t.me",
];

export function norm(text: string): string {
  return (text || "")
    .replace(/[ıİşŞğĞüÜöÖçÇ]/g, (ch) => TR_MAP[ch])
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function tokens(name: string): Set<string> {
  return new Set(norm(name).split(" ").filter((w) => w.length > 1 && !STOP.has(w)));
}

export function domainOf(url: string | null | undefined): string | null {
  if (!url) return null;
  let host: string;
  try {
    host = new URL(url.includes("//") ? url : `https://${url}`).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (host.startsWith("www.")) host = host.slice(4);
  if (!host || GENERIC_DOMAINS.some((g) => host === g || host.endsWith(`.${g}`))) return null;
  return host;
}

export function distanceM(lat1: number | null, lon1: number | null, lat2: number | null, lon2: number | null): number {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return Infinity;
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dp = toRad(lat2 - lat1);
  const dl = toRad(lon2 - lon1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** İsimde ortak ayırt edici kelime + yakın konum ise aynı şirket kabul edilir. */
export function sameCompany(
  a: { name: string; lat: number | null; lon: number | null },
  b: { name: string; lat: number | null; lon: number | null },
): boolean {
  const ta = tokens(a.name);
  const tb = tokens(b.name);
  if (!ta.size || !tb.size) return false;
  const d = distanceM(a.lat, a.lon, b.lat, b.lon);
  const shared = [...ta].filter((t) => tb.has(t)).length;
  if (shared === ta.size && shared === tb.size && d < 3000) return true;
  return shared > 0 && d < 400;
}
