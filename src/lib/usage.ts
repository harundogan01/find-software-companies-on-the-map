/** Google, HERE ve TomTom isteklerini sayar; aylık ücretsiz kotayı aşmayı engeller. */
import { getDb } from "./db";
import type { UsageStats } from "./types";

export type Source = "google" | "here" | "tomtom";

// Google: Text Search (Enterprise) aylık 1.000 istek ücretsiz → 900'de duruyoruz.
// HERE: Discover aylık 5.000 istek ücretsiz → 4.500'de duruyoruz.
// TomTom: günde 2.500 istek ücretsiz → 2.000'de duruyoruz.
const LIMITS: Record<Source, { monthly: number; daily: number; name: string }> = {
  google: {
    name: "Google",
    monthly: Number(process.env.MONTHLY_LIMIT || 900),
    daily: Number(process.env.DAILY_LIMIT || 60),
  },
  here: {
    name: "HERE",
    monthly: Number(process.env.HERE_MONTHLY_LIMIT || 4500),
    daily: Number(process.env.HERE_DAILY_LIMIT || 300),
  },
  tomtom: {
    name: "TomTom",
    monthly: Number(process.env.TOMTOM_MONTHLY_LIMIT || 50000),
    daily: Number(process.env.TOMTOM_DAILY_LIMIT || 2000),
  },
};

export class LimitReachedError extends Error {}

/** Google faturası günü/ayı Pasifik saatine göre sayar (HERE için de aynı gün kullanılır). */
export function pacificDay(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

async function counts(source: Source): Promise<{ today: number; month: number }> {
  const db = await getDb();
  const today = pacificDay();
  const [row] = await db.query<{ today: number; month: number }>(
    `SELECT
       COALESCE(SUM(count) FILTER (WHERE day = $2), 0)::int AS today,
       COALESCE(SUM(count), 0)::int AS month
     FROM api_usage WHERE source = $1 AND day LIKE $3`,
    [source, today, `${today.slice(0, 7)}%`],
  );
  return row;
}

export async function usageStats(): Promise<UsageStats> {
  const [g, h, t] = await Promise.all([counts("google"), counts("here"), counts("tomtom")]);
  return {
    today: g.today,
    month: g.month,
    dailyLimit: LIMITS.google.daily,
    monthlyLimit: LIMITS.google.monthly,
    here: process.env.HERE_API_KEY?.trim() ? { today: h.today, month: h.month, monthlyLimit: LIMITS.here.monthly } : null,
    tomtom: process.env.TOMTOM_API_KEY?.trim()
      ? { today: t.today, dailyLimit: LIMITS.tomtom.daily, month: t.month }
      : null,
  };
}

/** API'ye istek atmadan hemen önce çağrılır; sınır doluysa hata fırlatır. */
export async function reserveRequest(source: Source = "google"): Promise<void> {
  const { name, monthly, daily } = LIMITS[source];
  const s = await counts(source);
  if (s.month >= monthly) {
    throw new LimitReachedError(
      `${name}: bu ayın güvenli sınırına ulaşıldı (${s.month}/${monthly}). Ücret çıkmaması için yeni ay başına kadar bekleniyor.`,
    );
  }
  if (s.today >= daily) {
    throw new LimitReachedError(`${name}: bugünün sınırı doldu (${s.today}/${daily}). Yarın devam edebilirsin.`);
  }
  const db = await getDb();
  await db.query(
    `INSERT INTO api_usage (source, day, count) VALUES ($1, $2, 1)
     ON CONFLICT (source, day) DO UPDATE SET count = api_usage.count + 1`,
    [source, pacificDay()],
  );
}
