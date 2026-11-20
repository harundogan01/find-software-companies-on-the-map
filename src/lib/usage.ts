/** Google Places isteklerini sayar ve aylık ücretsiz kotayı aşmayı engeller. */
import { getDb } from "./db";
import type { UsageStats } from "./types";

// Google'ın ücretsiz kotası aylık 1.000 istek (Text Search Enterprise).
// Güvenlik payı bırakarak 900'de duruyoruz.
const MONTHLY_LIMIT = Number(process.env.MONTHLY_LIMIT || 900);
const DAILY_LIMIT = Number(process.env.DAILY_LIMIT || 60);

export class LimitReachedError extends Error {}

/** Google faturası günü/ayı Pasifik saatine göre sayar. */
export function pacificDay(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export async function usageStats(): Promise<UsageStats> {
  const db = await getDb();
  const today = pacificDay();
  const [row] = await db.query<{ today: number; month: number }>(
    `SELECT
       COALESCE(SUM(count) FILTER (WHERE day = $1), 0)::int AS today,
       COALESCE(SUM(count), 0)::int AS month
     FROM usage WHERE day LIKE $2`,
    [today, `${today.slice(0, 7)}%`],
  );
  return { today: row.today, month: row.month, dailyLimit: DAILY_LIMIT, monthlyLimit: MONTHLY_LIMIT };
}

/** Google'a istek atmadan hemen önce çağrılır; sınır doluysa hata fırlatır. */
export async function reserveRequest(): Promise<void> {
  const s = await usageStats();
  if (s.month >= MONTHLY_LIMIT) {
    throw new LimitReachedError(
      `Bu ayın güvenli sınırına ulaşıldı (${s.month}/${MONTHLY_LIMIT}). Ücret çıkmaması için yeni ay başına kadar tarama yapılamaz.`,
    );
  }
  if (s.today >= DAILY_LIMIT) {
    throw new LimitReachedError(`Bugünün tarama sınırı doldu (${s.today}/${DAILY_LIMIT}). Yarın devam edebilirsin.`);
  }
  const db = await getDb();
  await db.query(
    `INSERT INTO usage (day, count) VALUES ($1, 1)
     ON CONFLICT (day) DO UPDATE SET count = usage.count + 1`,
    [pacificDay()],
  );
}
