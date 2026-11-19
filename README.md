# İş Haritası

İstanbul'daki şirketleri bölge bölge tarar, daha önce incelediklerini gizler ve
şirket sitelerinde kariyer sayfası / açık ilan olup olmadığını otomatik kontrol eder.

## Özellikler
- **Bölge tarama:** Haritayı bir bölgeye getir, "Bu alanı tara" de (Google Places API).
- **Otomatik gizleme:** Siteye ya da kariyer sayfasına tıkladığın şirket "İncelendi" olur,
  "Yeni" listesinden çıkar. Aynı bölgeyi tekrar taradığında sadece yeni şirketler görünür.
- **Durumlar:** Yeni · İncelendi · Başvurdum · Gizli (+ not ekleme, geri al).
- **Kariyer kontrolü:** 🟢 ilan var · 🟡 kariyer sayfası var · ⚪ bulunamadı (tahmini).
- **Eşleştirme:** Aynı şirket web sitesi alan adı, Google kimliği veya isim + konumla tanınır.
- **Başlangıç verisi:** Google Haritam ve Yandex haritamdaki 353 şirket "İncelendi" olarak gelir (`app/seed.json`).
- **Ücret koruması:** Google'a yapılan her istek sayılır. Aylık ücretsiz kota 1.000;
  uygulama **900'de** (ve günde 60'ta) durur. Fotoğraf vb. ücretli alanlar hiç istenmez.
- **Telefon:** Tarayıcıda aç → "Ana ekrana ekle".

## Ortam değişkenleri
| Değişken | Açıklama |
|---|---|
| `GOOGLE_PLACES_API_KEY` | Google Places API (New) anahtarı (zorunlu) |
| `APP_PASSWORD` | Giriş şifresi. Sunucuda mutlaka ayarla, yoksa herkes kotanı kullanabilir |
| `DATABASE_URL` | PostgreSQL adresi (ör. Neon). Boşsa yerel SQLite (`data/`) kullanılır |
| `SECRET_KEY` | Oturum çerezi anahtarı (Render otomatik üretir) |
| `MONTHLY_LIMIT` / `DAILY_LIMIT` | İstek sınırları (varsayılan 900 / 60) |

## Yerelde çalıştırma
```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt pytest
GOOGLE_PLACES_API_KEY=... .venv/bin/uvicorn app.main:app --reload
```
Tarayıcıda http://127.0.0.1:8000 aç. Testler: `.venv/bin/python -m pytest -q`

## Yayınlama (Render, ücretsiz)
`render.yaml` hazır. Render'da "New → Blueprint" ile bu depoyu seç, sorulan
`GOOGLE_PLACES_API_KEY`, `APP_PASSWORD`, `DATABASE_URL` değerlerini gir.
Render'ın ücretsiz planında disk kalıcı olmadığı için veriler `DATABASE_URL` ile
ücretsiz bir PostgreSQL'de (ör. Neon) tutulur.
