# İş Haritası

İstanbul'daki şirketleri bölge bölge tarar, daha önce incelediklerini gizler ve
şirket sitelerinde kariyer sayfası / açık ilan olup olmadığını otomatik kontrol eder.

## Özellikler
- **Bölge tarama:** Haritayı bir bölgeye getir, "Bu alanı tara" de (Google Places API).
- **Otomatik gizleme:** Siteye ya da kariyer sayfasına tıkladığın şirket "İncelendi" olur ve
  "Yeni" listesinden çıkar. Aynı bölgeyi tekrar taradığında sadece yeni şirketler görünür.
- **Durumlar:** Yeni · İncelendi · Başvurdum · Gizli, not ekleme ve geri alma.
- **Kariyer kontrolü:** 🟢 ilan var · 🟡 kariyer sayfası var · ⚪ bulunamadı. Sonuçlar tahminidir.
- **Eşleştirme:** Aynı şirket Google kimliği, web sitesi alan adı ya da isim + konumla tanınır.
- **Başlangıç verisi:** Google ve Yandex haritalarındaki 353 şirket "İncelendi" olarak gelir
  (`src/data/seed.json`).
- **Ücret koruması:** Google'a giden her istek sayılır. Aylık ücretsiz kota 1.000; uygulama
  **900'de** (ve günde 60'ta) durur. Fotoğraf gibi ayrıca ücretlendirilen alanlar istenmez.
- **Telefon:** Tarayıcıda aç → "Ana ekrana ekle".

## Teknolojiler
Next.js (App Router) + React + TypeScript · Leaflet / react-leaflet · Neon PostgreSQL
(yerelde PGlite) · cheerio · Vitest · Netlify

## Klasörler
```
src/app/api/        Sunucu tarafı (Netlify'da fonksiyon olarak çalışır)
src/components/     Arayüz: App, MapView, CompanyCard
src/lib/            İş mantığı: veritabanı, Google araması, kariyer kontrolü, eşleştirme, istek sınırı
src/data/seed.json  Başlangıçta "incelendi" olarak gelen şirketler
tests/              Vitest testleri
```

## Ortam değişkenleri
| Değişken | Açıklama |
|---|---|
| `GOOGLE_PLACES_API_KEY` | Google Places API (New) anahtarı |
| `TOMTOM_API_KEY` | İsteğe bağlı. TomTom anahtarı; varsa her taramanın ilk sayfasında alandaki tüm "bilgisayar yazılımı" şirketleri de çekilir |
| `HERE_API_KEY` | İsteğe bağlı. HERE Discover anahtarı; varsa her taramanın ilk sayfasında HERE de sorgulanır (mağaza/servisler elenir) |
| `APP_PASSWORD` | Giriş şifresi. Sunucuda zorunlu, yoksa uygulama açılmaz |
| `DATABASE_URL` | Neon PostgreSQL adresi. Boşsa yerelde `.data/` klasöründe PGlite kullanılır |
| `SESSION_SECRET` | İsteğe bağlı. Boşsa şifreden türetilir |
| `MONTHLY_LIMIT` / `DAILY_LIMIT` | İsteğe bağlı Google istek sınırları (varsayılan 900 / 60) |
| `TOMTOM_DAILY_LIMIT` / `TOMTOM_MONTHLY_LIMIT` | İsteğe bağlı TomTom sınırları (varsayılan 2000 / 50000; ücretsiz kota günlük 2.500) |
| `HERE_MONTHLY_LIMIT` / `HERE_DAILY_LIMIT` | İsteğe bağlı HERE istek sınırları (varsayılan 4500 / 300; ücretsiz kota aylık 5.000) |

## Yerelde çalıştırma
```bash
pnpm install
cp .env.example .env.local   # GOOGLE_PLACES_API_KEY değerini doldur
pnpm dev
```
http://localhost:3000 adresini aç. Testler: `pnpm test` · Tip kontrolü: `pnpm typecheck`

## Netlify'a yükleme
1. Netlify'da **Add new project → Import an existing project → GitHub** ile bu depoyu seç.
   Derleme ayarları `netlify.toml` dosyasından otomatik gelir.
2. **Environment variables** bölümüne `GOOGLE_PLACES_API_KEY`, `APP_PASSWORD`, `DATABASE_URL` (ve istersen `TOMTOM_API_KEY`, `HERE_API_KEY`) ekle.
3. Deploy et. Tablolar ve başlangıç verisi ilk açılışta otomatik oluşturulur.

## Tekrar tarama koruması

Aynı sorguyla, aynı alanı (ya da onu kapsayan daha büyük bir alanı) son 30 gün içinde taradıysan uygulama istek harcamadan sorar; onaylarsan yine tarar.
