/** Arayüzde kullanılan sabitler ve yardımcılar (sunucuya bağımlılığı yok). */
import type { CareerStatus, Company, Status } from "./types";

/** Hazır bölgeler: [güney, batı, kuzey, doğu] */
export const REGIONS: [string, [number, number, number, number]][] = [
  // Avrupa yakası
  ["Karaköy / Galata", [41.018, 28.965, 41.032, 28.985]],
  ["Nişantaşı / Şişli", [41.042, 28.978, 41.058, 28.998]],
  ["Mecidiyeköy", [41.058, 28.982, 41.073, 29.005]],
  ["Beşiktaş / Zincirlikuyu", [41.04, 28.995, 41.068, 29.02]],
  ["Levent / 4.Levent", [41.066, 28.995, 41.095, 29.025]],
  ["Kağıthane", [41.068, 28.955, 41.095, 28.995]],
  ["Maslak", [41.1, 29.005, 41.122, 29.04]],
  ["Yıldız Teknopark (Davutpaşa)", [41.018, 28.88, 41.032, 28.9]],
  // Anadolu yakası
  ["Üsküdar", [41.01, 29.0, 41.04, 29.06]],
  ["Kadıköy / Kozyatağı", [40.955, 29.02, 41.015, 29.11]],
  ["Ataşehir", [40.975, 29.09, 41.0, 29.135]],
  ["Ümraniye", [41.005, 29.09, 41.04, 29.14]],
  ["Kartal / Maltepe", [40.88, 29.1, 40.94, 29.2]],
  ["Pendik / Kurtköy", [40.87, 29.22, 40.935, 29.32]],
  ["Teknopark İstanbul (Pendik)", [40.903, 29.3, 40.925, 29.33]],
  ["Tuzla", [40.81, 29.27, 40.88, 29.4]],
  // Kocaeli
  ["Çayırova / Gebze", [40.79, 29.36, 40.84, 29.45]],
  ["GOSB / TÜBİTAK MAM / Bilişim Vadisi", [40.765, 29.43, 40.8, 29.53]],
];

export const QUERIES = [
  "yazılım firması",
  "bilişim şirketi",
  "teknoloji şirketi",
  "yazılım geliştirme",
  "mobil uygulama geliştirme",
  "e-ticaret yazılım",
];

export type FilterKey = "new" | "nosite" | "jobs" | "page" | "applied" | "reviewed" | "hidden" | "all";

export const FILTERS: { key: FilterKey; label: string; test: (c: Company) => boolean }[] = [
  // Sitesiz şirketler kariyer kontrolü yapılamadığı için ayrı filtrede
  { key: "new", label: "Yeni", test: (c) => c.status === "new" && !!c.website },
  { key: "jobs", label: "🟢 İlan var", test: (c) => c.status === "new" && c.career_status === "jobs" },
  { key: "page", label: "🟡 Kariyer sayfası", test: (c) => c.status === "new" && c.career_status === "page" },
  { key: "nosite", label: "🔎 Sitesiz", test: (c) => c.status === "new" && !c.website },
  { key: "applied", label: "✅ Başvurdum", test: (c) => c.status === "applied" },
  { key: "reviewed", label: "👀 İncelendi", test: (c) => c.status === "reviewed" },
  { key: "hidden", label: "🙈 Gizlenen", test: (c) => c.status === "hidden" },
  { key: "all", label: "Tümü", test: (c) => c.status !== "hidden" },
];

export const CAREER: Record<CareerStatus, { color: string; label: string; order: number }> = {
  jobs: { color: "#16a34a", label: "🟢 İlan var", order: 0 },
  page: { color: "#d97706", label: "🟡 Kariyer sayfası var", order: 1 },
  checking: { color: "#6366f1", label: "⏳ Kontrol ediliyor…", order: 2 },
  unknown: { color: "#6366f1", label: "❔ Henüz kontrol edilmedi", order: 3 },
  none: { color: "#9ca3af", label: "⚪ Kariyer sayfası bulunamadı", order: 4 },
  error: { color: "#cbd5e1", label: "⚠️ Site açılamadı", order: 5 },
  nosite: { color: "#cbd5e1", label: "🚫 Web sitesi yok", order: 6 },
};

export const STATUS_LABEL: Record<Status, string> = {
  new: "Yeni",
  reviewed: "İncelendi",
  applied: "Başvuruldu",
  hidden: "Gizli",
};

export function markerColor(c: Company): string {
  if (c.status === "applied") return "#2563eb";
  if (c.status === "reviewed" || c.status === "hidden") return "#6b7280";
  return CAREER[c.career_status]?.color ?? CAREER.unknown.color;
}

/** Yalnızca http(s) linklerine izin verir. */
export function safeUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const x = new URL(u);
    return x.protocol === "http:" || x.protocol === "https:" ? x.href : null;
  } catch {
    return null;
  }
}

export interface Box {
  south: number;
  west: number;
  north: number;
  east: number;
}

export function inBox(c: Company, b: Box | null): boolean {
  if (!b) return true;
  return c.lat != null && c.lon != null && c.lat >= b.south && c.lat <= b.north && c.lon >= b.west && c.lon <= b.east;
}

export function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(`ih.${key}`);
  } catch {
    return null;
  }
}

export function storageSet(key: string, value: string): void {
  try {
    localStorage.setItem(`ih.${key}`, value);
  } catch {
    /* gizli sekme vb. */
  }
}
