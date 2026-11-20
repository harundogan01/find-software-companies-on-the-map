/** Şirket kayıtları: listeleme, durum değiştirme ve Google sonuçlarını birleştirme. */
import { getDb } from "./db";
import { domainOf, sameCompany } from "./matching";
import type { Place } from "./places";
import type { CareerResult, Company, Status } from "./types";

export async function listCompanies(): Promise<Company[]> {
  const db = await getDb();
  return db.query<Company>(`SELECT * FROM companies ORDER BY updated_at DESC LIMIT 5000`);
}

export async function getCompany(id: number): Promise<Company | null> {
  const db = await getDb();
  const [row] = await db.query<Company>(`SELECT * FROM companies WHERE id = $1`, [id]);
  return row ?? null;
}

export async function updateCompany(id: number, patch: { status?: Status; note?: string }): Promise<Company | null> {
  const db = await getDb();
  const [row] = await db.query<Company>(
    `UPDATE companies
     SET status = COALESCE($2, status),
         note = CASE WHEN $3::boolean THEN $4 ELSE note END,
         updated_at = now()
     WHERE id = $1 RETURNING *`,
    [id, patch.status ?? null, patch.note !== undefined, patch.note ?? null],
  );
  return row ?? null;
}

/** Siteye ya da kariyer sayfasına tıklanınca: yeni ise "incelendi" yap. */
export async function markVisited(id: number): Promise<Company | null> {
  const db = await getDb();
  await db.query(`UPDATE companies SET status = 'reviewed', updated_at = now() WHERE id = $1 AND status = 'new'`, [id]);
  return getCompany(id);
}

export async function saveCareer(id: number, r: CareerResult): Promise<Company | null> {
  const db = await getDb();
  const [row] = await db.query<Company>(
    `UPDATE companies SET career_status = $2, career_url = $3, career_info = $4, career_checked_at = now()
     WHERE id = $1 RETURNING *`,
    [id, r.career_status, r.career_url, r.career_info],
  );
  return row ?? null;
}

interface Incoming {
  place_id: string;
  name: string;
  lat: number | null;
  lon: number | null;
  address: string | null;
  website: string | null;
  domain: string | null;
  phone: string | null;
  maps_url: string | null;
  category: string | null;
}

function toIncoming(p: Place): Incoming {
  return {
    place_id: p.id,
    name: p.displayName?.text || "(isimsiz)",
    lat: p.location?.latitude ?? null,
    lon: p.location?.longitude ?? null,
    address: p.formattedAddress ?? null,
    website: p.websiteUri ?? null,
    domain: domainOf(p.websiteUri),
    phone: p.nationalPhoneNumber ?? null,
    maps_url: p.googleMapsUri ?? null,
    category: p.primaryTypeDisplayName?.text ?? null,
  };
}

type Existing = Pick<Company, "id" | "place_id" | "name" | "lat" | "lon" | "domain">;

/**
 * Bir sayfa Google sonucunu kaydeder. Sunucusuz fonksiyonun süre sınırına
 * takılmamak için sorgu sayısı sabit tutulur: 1 okuma + 1 güncelleme + 1 ekleme.
 */
export async function upsertPlaces(places: Place[]): Promise<{ found: number; newIds: number[] }> {
  const items = places.filter((p) => p.businessStatus !== "CLOSED_PERMANENTLY").map(toIncoming);
  if (!items.length) return { found: 0, newIds: [] };
  const db = await getDb();

  const lats = items.map((i) => i.lat).filter((v): v is number => v != null);
  const lons = items.map((i) => i.lon).filter((v): v is number => v != null);
  const box = lats.length
    ? [Math.min(...lats) - 0.03, Math.max(...lats) + 0.03, Math.min(...lons) - 0.04, Math.max(...lons) + 0.04]
    : [0, 0, 0, 0];

  const candidates = await db.query<Existing>(
    `SELECT id, place_id, name, lat, lon, domain FROM companies
     WHERE place_id = ANY($1::text[])
        OR domain = ANY($2::text[])
        OR (lat BETWEEN $3 AND $4 AND lon BETWEEN $5 AND $6)`,
    [items.map((i) => i.place_id), items.map((i) => i.domain).filter(Boolean), ...box],
  );

  const updates: { id: number; item: Incoming }[] = [];
  const inserts: Incoming[] = [];
  const claimed = new Set<number>();
  for (const item of items) {
    const match =
      candidates.find((c) => c.place_id === item.place_id) ??
      (item.domain ? candidates.find((c) => c.domain === item.domain && !claimed.has(c.id)) : undefined) ??
      candidates.find((c) => !c.place_id && !claimed.has(c.id) && sameCompany(item, c)) ??
      candidates.find((c) => !claimed.has(c.id) && sameCompany(item, c));
    if (match) {
      claimed.add(match.id);
      updates.push({ id: match.id, item });
    } else {
      inserts.push(item);
    }
  }

  if (updates.length) {
    // Eksik bilgileri doldur; mevcut durum, not ve kariyer sonucu korunur.
    const col = <K extends keyof Incoming>(k: K) => updates.map((u) => u.item[k]);
    await db.query(
      `UPDATE companies c SET
         place_id = COALESCE(c.place_id, u.place_id),
         lat = CASE WHEN c.place_id IS NULL THEN u.lat ELSE c.lat END,
         lon = CASE WHEN c.place_id IS NULL THEN u.lon ELSE c.lon END,
         address = COALESCE(c.address, u.address),
         website = COALESCE(c.website, u.website),
         domain = COALESCE(c.domain, u.domain),
         phone = COALESCE(c.phone, u.phone),
         maps_url = COALESCE(c.maps_url, u.maps_url),
         category = COALESCE(c.category, u.category),
         career_status = CASE WHEN c.website IS NULL AND u.website IS NOT NULL AND c.career_status IN ('unknown', 'nosite')
                              THEN 'unknown' ELSE c.career_status END,
         updated_at = now()
       FROM unnest($1::int[], $2::text[], $3::float8[], $4::float8[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[])
         AS u(id, place_id, lat, lon, address, website, domain, phone, maps_url, category)
       WHERE c.id = u.id
         AND NOT EXISTS (SELECT 1 FROM companies o WHERE o.place_id = u.place_id AND o.id <> c.id)`,
      [
        updates.map((u) => u.id), col("place_id"), col("lat"), col("lon"), col("address"),
        col("website"), col("domain"), col("phone"), col("maps_url"), col("category"),
      ],
    );
  }

  let newIds: number[] = [];
  if (inserts.length) {
    const col = <K extends keyof Incoming>(k: K) => inserts.map((i) => i[k]);
    const rows = await db.query<{ id: number }>(
      `INSERT INTO companies (place_id, name, lat, lon, address, website, domain, phone, maps_url, category,
                              source, status, career_status, career_info)
       SELECT pid, n, la, lo, a, w, d, ph, m, cat, 'google', 'new',
              CASE WHEN w IS NULL THEN 'nosite' ELSE 'unknown' END,
              CASE WHEN w IS NULL THEN 'Web sitesi yok' END
       FROM unnest($1::text[], $2::text[], $3::float8[], $4::float8[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[])
         AS t(pid, n, la, lo, a, w, d, ph, m, cat)
       ON CONFLICT (place_id) DO NOTHING
       RETURNING id`,
      [
        col("place_id"), col("name"), col("lat"), col("lon"), col("address"),
        col("website"), col("domain"), col("phone"), col("maps_url"), col("category"),
      ],
    );
    newIds = rows.map((r) => r.id);
  }
  return { found: items.length, newIds };
}

export async function logScan(query: string, bbox: number[], found: number, created: number): Promise<void> {
  const db = await getDb();
  await db.query(`INSERT INTO scans (query, bbox, found, new) VALUES ($1, $2, $3, $4)`, [
    query, bbox.map((x) => x.toFixed(5)).join(","), found, created,
  ]);
}
