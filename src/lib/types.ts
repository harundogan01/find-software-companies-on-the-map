export type Status = "new" | "reviewed" | "applied" | "hidden";
export const STATUSES: Status[] = ["new", "reviewed", "applied", "hidden"];

/** checking yalnızca arayüzde kullanılır, veritabanına yazılmaz. */
export type CareerStatus = "unknown" | "checking" | "nosite" | "none" | "page" | "jobs" | "error";

export interface Company {
  id: number;
  place_id: string | null;
  name: string;
  lat: number | null;
  lon: number | null;
  address: string | null;
  website: string | null;
  domain: string | null;
  phone: string | null;
  maps_url: string | null;
  category: string | null;
  region: string | null;
  source: string | null;
  status: Status;
  note: string | null;
  career_status: CareerStatus;
  career_url: string | null;
  career_info: string | null;
  career_checked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CareerResult {
  career_status: Exclude<CareerStatus, "checking" | "unknown">;
  career_url: string | null;
  career_info: string | null;
}

export interface UsageStats {
  today: number;
  month: number;
  dailyLimit: number;
  monthlyLimit: number;
  /** HERE anahtarı tanımlı değilse null */
  here?: { today: number; month: number; monthlyLimit: number } | null;
  /** TomTom'un sınırı günlük; anahtar yoksa null */
  tomtom?: { today: number; dailyLimit: number; month: number } | null;
}

export type SourceResult = { found: number; new: number; dropped: number } | { error: string };

export interface ScanResult {
  requests: number;
  found: number;
  new: number;
  known: number;
  nextPageToken: string | null;
  usage: UsageStats;
  /** Yalnızca ilk sayfada; HERE kapalıysa yok */
  here?: SourceResult;
  tomtom?: SourceResult;
  /** Google hata verdi ama diğer kaynakların sonuçları kaydedildi */
  warning?: string;
  /** Bu alan bu sorguyla yakın zamanda tarandı; istek atılmadı */
  cached?: { scannedAt: string; days: number };
}
