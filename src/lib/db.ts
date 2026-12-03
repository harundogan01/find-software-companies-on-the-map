/**
 * Veritabanı katmanı.
 * - DATABASE_URL varsa (Netlify'da): Neon PostgreSQL, HTTP sürücüsü ile.
 * - Yoksa (yerelde / testte): PGlite, yani tarayıcı gerektirmeyen gömülü PostgreSQL.
 * İkisi de aynı SQL'i çalıştırır.
 */
import seed from "@/data/seed.json";

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

let dbPromise: Promise<Db> | null = null;
let readyPromise: Promise<void> | null = null;

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL?.trim();
  if (url) {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    return {
      query: async <T,>(text: string, params: unknown[] = []) => (await sql.query(text, params)) as T[],
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite(process.env.PGLITE_DIR || "./.data/pglite");
  return {
    query: async <T,>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows,
  };
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS companies (
    id SERIAL PRIMARY KEY,
    place_id TEXT UNIQUE,
    name TEXT NOT NULL,
    lat DOUBLE PRECISION,
    lon DOUBLE PRECISION,
    address TEXT,
    website TEXT,
    domain TEXT,
    phone TEXT,
    maps_url TEXT,
    category TEXT,
    region TEXT,
    source TEXT,
    status TEXT NOT NULL DEFAULT 'new',
    note TEXT,
    career_status TEXT NOT NULL DEFAULT 'unknown',
    career_url TEXT,
    career_info TEXT,
    career_checked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS companies_domain_idx ON companies (domain)`,
  `CREATE INDEX IF NOT EXISTS companies_latlon_idx ON companies (lat, lon)`,
  `CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS scans (
    id SERIAL PRIMARY KEY,
    query TEXT,
    bbox TEXT,
    found INTEGER,
    new INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY)`,
  `CREATE TABLE IF NOT EXISTS api_usage (
    source TEXT NOT NULL,
    day TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (source, day)
  )`,
  // Eski tek kaynaklı sayaçtaki Google sayılarını bir kez taşı
  `INSERT INTO api_usage (source, day, count) SELECT 'google', day, count FROM usage ON CONFLICT DO NOTHING`,
  `CREATE INDEX IF NOT EXISTS scans_query_idx ON scans (lower(query), created_at)`,
];

interface SeedRow {
  name: string;
  lat: number;
  lon: number;
  address?: string;
  region?: string;
  source?: string;
}

async function prepare(db: Db): Promise<void> {
  for (const stmt of SCHEMA) await db.query(stmt);
  // Başlangıç listesini yalnızca bir kez ekle (aynı anda iki istek gelse bile).
  const won = await db.query(`INSERT INTO meta (key) VALUES ('seeded') ON CONFLICT DO NOTHING RETURNING key`);
  if (!won.length) return;
  const rows = seed as SeedRow[];
  await db.query(
    `INSERT INTO companies (name, lat, lon, address, region, source, status)
     SELECT n, la, lo, a, r, s, 'reviewed'
     FROM unnest($1::text[], $2::float8[], $3::float8[], $4::text[], $5::text[], $6::text[]) AS t(n, la, lo, a, r, s)`,
    [
      rows.map((r) => r.name),
      rows.map((r) => r.lat),
      rows.map((r) => r.lon),
      rows.map((r) => r.address ?? null),
      rows.map((r) => r.region ?? null),
      rows.map((r) => r.source ?? "import"),
    ],
  );
}

/** Tablolar hazır, başlangıç verisi eklenmiş bir bağlantı döner. */
export async function getDb(): Promise<Db> {
  dbPromise ??= createDb();
  const db = await dbPromise;
  readyPromise ??= prepare(db).catch((err) => {
    readyPromise = null; // bir sonraki istekte tekrar dene
    throw err;
  });
  await readyPromise;
  return db;
}

/** Testler için: bağlantıyı sıfırlar. */
export function resetDbForTests(): void {
  dbPromise = null;
  readyPromise = null;
}
