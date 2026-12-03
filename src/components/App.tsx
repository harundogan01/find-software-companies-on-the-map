"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Company, ScanResult, SourceResult, Status, UsageStats } from "@/lib/types";
import {
  CAREER, FILTERS, QUERIES, REGIONS, STATUS_LABEL, inBox, storageGet, storageSet, type Box, type FilterKey,
} from "@/lib/ui";
import CompanyCard, { type CardAction } from "./CompanyCard";
import type { MapCommand } from "./MapView";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="map" />,
});

const LIST_LIMIT = 300;
const CHECK_CONCURRENCY = 3;
const AUTO_CHECK_LIMIT = 60;

type AuthState = "loading" | "login" | "ready" | "misconfigured";

interface Toast {
  id: number;
  message: ReactNode;
  actionLabel?: string;
  action?: () => void;
}

class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    credentials: "same-origin",
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as { detail?: string }).detail ?? `Hata (${res.status})`, res.status);
  return data as T;
}

function readInitialView(): { center: [number, number]; zoom: number } {
  try {
    const v = JSON.parse(storageGet("view") ?? "null");
    if (Array.isArray(v?.c) && typeof v?.z === "number") return { center: v.c, zoom: v.z };
  } catch {
    /* yok say */
  }
  return { center: [41.06, 29.02], zoom: 12 };
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>("loading");
  const [needPassword, setNeedPassword] = useState(false);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [filter, setFilter] = useState<FilterKey>("new");
  const [inView, setInView] = useState(true);
  const [box, setBox] = useState<Box | null>(null);
  const [focusId, setFocusId] = useState<number | null>(null);
  const [command, setCommand] = useState<MapCommand | null>(null);
  const [usage, setUsage] = useState<UsageStats | null>(null);
  const [query, setQuery] = useState(QUERIES[0]);
  const [pages, setPages] = useState(3);
  const [scanning, setScanning] = useState<string | null>(null);
  const [checking, setChecking] = useState<Set<number>>(new Set());
  // Siteye tıklanan şirketler: filtre değişene ya da tarama yapılana kadar listede soluk kalır
  const [visited, setVisited] = useState<Set<number>>(new Set());
  const [toast, setToast] = useState<Toast | null>(null);
  const [initialView] = useState(readInitialView);
  const zoomRef = useRef(initialView.zoom);

  // ---------- yardımcılar ----------
  const showToast = useCallback((message: ReactNode, actionLabel?: string, action?: () => void) => {
    setToast({ id: Date.now() + Math.random(), message, actionLabel, action });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((cur) => (cur?.id === toast.id ? null : cur)), toast.actionLabel ? 7000 : 9000);
    return () => clearTimeout(t);
  }, [toast]);

  const handleError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        setAuth("login");
        return;
      }
      showToast(`⚠️ ${err instanceof Error ? err.message : String(err)}`);
    },
    [showToast],
  );

  const replaceCompany = useCallback((updated: Company) => {
    setCompanies((list) => list.map((c) => (c.id === updated.id ? updated : c)));
  }, []);

  // ---------- kariyer kontrol kuyruğu ----------
  const queue = useRef<number[]>([]);
  const queued = useRef(new Set<number>());
  const active = useRef(0);

  const pump = useCallback(() => {
    while (active.current < CHECK_CONCURRENCY && queue.current.length) {
      const id = queue.current.shift()!;
      active.current++;
      api<Company>(`/api/companies/${id}/check`, { method: "POST" })
        .then(replaceCompany)
        .catch((err) => {
          if (err instanceof ApiError && err.status === 401) setAuth("login");
        })
        .finally(() => {
          active.current--;
          queued.current.delete(id);
          setChecking(new Set(queued.current));
          pump();
        });
    }
  }, [replaceCompany]);

  const enqueueChecks = useCallback(
    (ids: number[]) => {
      for (const id of ids) {
        if (queued.current.has(id)) continue;
        queued.current.add(id);
        queue.current.push(id);
      }
      setChecking(new Set(queued.current));
      pump();
    },
    [pump],
  );

  // ---------- veri ----------
  const load = useCallback(async () => {
    const [list, u] = await Promise.all([api<Company[]>("/api/companies"), api<UsageStats>("/api/usage")]);
    setCompanies(list);
    setUsage(u);
    const pending = list
      .filter((c) => c.status === "new" && c.website && c.career_status === "unknown")
      .slice(0, AUTO_CHECK_LIMIT)
      .map((c) => c.id);
    if (pending.length) enqueueChecks(pending);
  }, [enqueueChecks]);

  useEffect(() => {
    setFilter((storageGet("filter") as FilterKey) || "new");
    setInView(storageGet("inView") !== "0");
    api<{ authed: boolean; needPassword: boolean; misconfigured: boolean }>("/api/me")
      .then((me) => {
        setNeedPassword(me.needPassword);
        if (me.misconfigured) setAuth("misconfigured");
        else if (!me.authed) setAuth("login");
        else setAuth("ready");
      })
      .catch(handleError);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, [handleError]);

  useEffect(() => {
    if (auth === "ready") load().catch(handleError);
  }, [auth, load, handleError]);

  // ---------- işlemler ----------
  const setStatus = useCallback(
    async (c: Company, status: Status, undoable = true) => {
      const prev = c.status;
      setCompanies((list) => list.map((x) => (x.id === c.id ? { ...x, status } : x)));
      // Soluk kartta bir durum seçildiyse artık listede tutma
      setVisited((v) => {
        if (!v.has(c.id)) return v;
        const next = new Set(v);
        next.delete(c.id);
        return next;
      });
      try {
        replaceCompany(await api<Company>(`/api/companies/${c.id}`, { method: "PATCH", body: { status } }));
        if (undoable && prev !== status) {
          showToast(`${c.name} → ${STATUS_LABEL[status]}`, "Geri al", () => setStatus({ ...c, status }, prev, false));
        }
      } catch (err) {
        setCompanies((list) => list.map((x) => (x.id === c.id ? { ...x, status: prev } : x)));
        handleError(err);
      }
    },
    [replaceCompany, showToast, handleError],
  );

  const onVisit = useCallback(
    (c: Company) => {
      if (c.status !== "new") return;
      setVisited((v) => new Set(v).add(c.id));
      setCompanies((list) => list.map((x) => (x.id === c.id ? { ...x, status: "reviewed" } : x)));
      api<Company>(`/api/companies/${c.id}/visit`, { method: "POST" })
        .then((updated) => {
          replaceCompany(updated);
          showToast(`${c.name} incelendi olarak işaretlendi`, "Geri al", () => setStatus(updated, "new", false));
        })
        .catch(handleError);
    },
    [replaceCompany, showToast, setStatus, handleError],
  );

  const onVisitById = useCallback(
    (id: number) => {
      const c = companies.find((x) => x.id === id);
      if (c) onVisit(c);
    },
    [companies, onVisit],
  );

  const onAction = useCallback(
    (action: CardAction, c: Company) => {
      if (action === "locate") {
        if (c.lat != null && c.lon != null) setCommand({ seq: Date.now(), center: [c.lat, c.lon], zoom: 16 });
        setFocusId(c.id);
      } else if (action === "check") {
        enqueueChecks([c.id]);
      } else if (action === "site") {
        const input = window.prompt(
          `${c.name} web sitesi (ör. firma.com.tr).\nKaydedince kariyer sayfası otomatik kontrol edilir:`,
          "",
        );
        if (!input?.trim()) return;
        api<Company>(`/api/companies/${c.id}`, { method: "PATCH", body: { website: input } })
          .then((row) => {
            replaceCompany(row);
            enqueueChecks([row.id]);
            showToast(`${row.name}: site kaydedildi ve "Yeni" listesine taşındı; kariyer sayfası kontrol ediliyor.`);
          })
          .catch(handleError);
      } else if (action === "note") {
        const note = window.prompt(`${c.name} için not:`, c.note ?? "");
        if (note === null) return;
        api<Company>(`/api/companies/${c.id}`, { method: "PATCH", body: { note } }).then(replaceCompany).catch(handleError);
      } else {
        setStatus(c, action);
      }
    },
    [enqueueChecks, replaceCompany, setStatus, handleError, showToast],
  );

  const onSelect = useCallback((id: number) => {
    setFocusId(id);
    requestAnimationFrame(() => document.getElementById(`card-${id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }, []);

  const onViewChange = useCallback((b: Box, center: [number, number], zoom: number) => {
    setBox(b);
    zoomRef.current = zoom;
    storageSet("view", JSON.stringify({ c: center, z: zoom }));
  }, []);

  const changeFilter = (key: FilterKey) => {
    setFilter(key);
    setFocusId(null);
    setVisited(new Set());
    storageSet("filter", key);
  };

  const scan = async () => {
    const q = query.trim();
    if (q.length < 2) return showToast("Ne aranacağını yaz (ör. yazılım firması)");
    if (!box) return;
    if (
      zoomRef.current < 13 &&
      !window.confirm(
        "Alan çok geniş: Google bir aramada en fazla 60 sonuç verir, çoğu şirket kaçabilir.\nDaha iyi sonuç için yakınlaştır. Yine de taransın mı?",
      )
    ) {
      return;
    }
    const bbox = [box.south, box.west, box.north, box.east];
    let token: string | null = null;
    let found = 0;
    let created = 0;
    let requests = 0;
    let warning: string | null = null;
    const extra: { name: string; r: SourceResult }[] = [];
    let force = false;
    try {
      for (let i = 0; i < pages; i++) {
        setScanning(`Taranıyor… (${i + 1}/${pages})`);
        let r: ScanResult;
        try {
          r = await api<ScanResult>("/api/scan", { method: "POST", body: { query: q, bbox, pageToken: token, force } });
        } catch (err) {
          if (!requests) throw err;
          warning = err instanceof Error ? err.message : String(err);
          break;
        }
        if (r.cached) {
          setUsage(r.usage);
          const when = r.cached.days === 0 ? "bugün" : `${r.cached.days} gün önce`;
          if (
            !window.confirm(
              `Bu alan "${q}" ile ${when} zaten tarandı; sonuçlar listede.\nYine de tekrar taransın mı? (istek harcar)`,
            )
          ) {
            return;
          }
          force = true;
          i--;
          continue;
        }
        if (r.tomtom) extra.push({ name: "TomTom", r: r.tomtom });
        if (r.here) extra.push({ name: "HERE", r: r.here });
        if (r.warning) warning = r.warning;
        requests += r.requests;
        found += r.found;
        created += r.new;
        setUsage(r.usage);
        token = r.nextPageToken;
        if (!token) break;
      }
      showToast(
        <>
          Google: {found} şirket, <b>{created} yeni</b>, {found - created} zaten biliniyordu ({requests} istek).
          {extra.map(({ name, r: x }) =>
            "error" in x ? (
              <span key={name}>
                <br />⚠️ {name}: {x.error}
              </span>
            ) : (
              <span key={name}>
                <br />
                {name}: {x.found} şirket, <b>{x.new} yeni</b>
                {x.dropped ? ` (${x.dropped} mağaza/okul vb. elendi)` : ""}
              </span>
            ),
          )}
          {warning ? (
            <>
              <br />⚠️ {warning}
            </>
          ) : token ? (
            <>
              <br />Bu alanda daha fazla sonuç var; haritayı yakınlaştırıp parça parça tara.
            </>
          ) : null}
        </>,
      );
      changeFilter("new");
      setVisited(new Set());
      await load();
    } catch (err) {
      handleError(err);
    } finally {
      setScanning(null);
    }
  };

  // ---------- görünüm ----------
  const filterDef = FILTERS.find((f) => f.key === filter) ?? FILTERS[0];
  const area = inView ? box : null;

  const counts = useMemo(() => {
    const inArea = companies.filter((c) => inBox(c, area));
    return Object.fromEntries(FILTERS.map((f) => [f.key, inArea.filter(f.test).length])) as Record<FilterKey, number>;
  }, [companies, area]);

  const markers = useMemo(
    () => companies.filter((c) => filterDef.test(c) || visited.has(c.id)),
    [companies, filterDef, visited],
  );

  const list = useMemo(
    () =>
      markers
        .filter((c) => inBox(c, area))
        .sort(
          (a, b) =>
            (CAREER[a.career_status]?.order ?? 9) - (CAREER[b.career_status]?.order ?? 9) || a.name.localeCompare(b.name, "tr"),
        ),
    [markers, area],
  );

  if (auth === "loading") return <div className="loading">Yükleniyor…</div>;
  if (auth === "misconfigured") {
    return (
      <div className="login">
        <div className="login-card">
          <h1>Kurulum eksik</h1>
          <p>Sunucuda APP_PASSWORD ortam değişkeni ayarlanmamış. Netlify → Site configuration → Environment variables bölümünden ekle.</p>
        </div>
      </div>
    );
  }
  if (auth === "login") return <Login onSuccess={() => setAuth("ready")} />;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/icon.svg" alt="" width={26} height={26} />
          <span>İş Haritası</span>
        </div>
        <div
          className={`usage${usage && usage.month >= usage.monthlyLimit * 0.8 ? " warn" : ""}`}
          title="Google'a yapılan istekler (aylık 1.000 ücretsiz; uygulama 900'de durur). HERE: aylık 5.000 ücretsiz; 4.500'de durur. TomTom: günlük 2.500 ücretsiz; 2.000'de durur."
        >
          {usage ? (
            <>
              Bu ay {usage.month}/{usage.monthlyLimit}
              <span className="long">
                {" "}istek · bugün {usage.today}
                {usage.here ? ` · HERE ${usage.here.month}/${usage.here.monthlyLimit}` : ""}
                {usage.tomtom ? ` · TomTom bugün ${usage.tomtom.today}/${usage.tomtom.dailyLimit}` : ""}
              </span>
            </>
          ) : (
            "…"
          )}
        </div>
        {needPassword && (
          <button
            className="icon-btn"
            onClick={() => api("/api/logout", { method: "POST" }).finally(() => setAuth("login"))}
          >
            Çıkış
          </button>
        )}
      </header>

      <section className="toolbar">
        <select
          id="region"
          aria-label="Bölgeye git"
          value=""
          onChange={(e) => {
            const r = REGIONS[Number(e.target.value)];
            if (r) setCommand({ seq: Date.now(), fit: r[1] });
          }}
        >
          <option value="">📍 Bölgeye git…</option>
          {REGIONS.map(([name], i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
        </select>
        <div className="scan-group">
          <input value={query} onChange={(e) => setQuery(e.target.value)} list="queries" aria-label="Arama" placeholder="Ne aransın?" />
          <datalist id="queries">
            {QUERIES.map((q) => (
              <option key={q} value={q} />
            ))}
          </datalist>
          <select value={pages} onChange={(e) => setPages(Number(e.target.value))} aria-label="Sonuç sayısı" title="Her 20 sonuç 1 istek kullanır">
            <option value={1}>20 sonuç</option>
            <option value={2}>40 sonuç</option>
            <option value={3}>60 sonuç</option>
          </select>
          <button className="primary" onClick={scan} disabled={!!scanning} aria-label="Bu alanı tara">
            {scanning ? `⏳` : "🔎"}
            <span className="scan-label"> {scanning ?? "Bu alanı tara"}</span>
          </button>
        </div>
      </section>

      <main className="layout">
        <div className="map-wrap">
          <MapView
            companies={markers}
            initialView={initialView}
            command={command}
            onViewChange={onViewChange}
            onSelect={onSelect}
            onVisit={onVisitById}
          />
        </div>
        <aside className="panel">
          <div className="filters" role="tablist">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                role="tab"
                aria-selected={filter === f.key}
                className={`chip${filter === f.key ? " active" : ""}`}
                onClick={() => changeFilter(f.key)}
              >
                {f.label}
                <b>{counts[f.key]}</b>
              </button>
            ))}
          </div>
          <label className="inview">
            <input
              type="checkbox"
              checked={inView}
              onChange={(e) => {
                setInView(e.target.checked);
                storageSet("inView", e.target.checked ? "1" : "0");
              }}
            />
            Sadece haritada görünen alan
          </label>
          <div className="legend">
            <span><i style={{ background: CAREER.jobs.color }} />İlan var</span>
            <span><i style={{ background: CAREER.page.color }} />Kariyer sayfası</span>
            <span><i style={{ background: CAREER.none.color }} />Bulunamadı</span>
            <span><i style={{ background: CAREER.unknown.color }} />Kontrol ediliyor</span>
          </div>
          <div className="list">
            {list.length === 0 ? (
              <div className="empty">
                {filter === "new" ? (
                  <>
                    Bu alanda yeni şirket yok.
                    <br />
                    Haritayı bir bölgeye getirip <b>“Bu alanı tara”</b>ya bas.
                  </>
                ) : (
                  "Bu filtrede şirket yok."
                )}
              </div>
            ) : (
              <>
                {list.slice(0, LIST_LIMIT).map((c) => (
                  <CompanyCard
                    key={c.id}
                    company={c}
                    focused={focusId === c.id}
                    visited={visited.has(c.id) && !filterDef.test(c)}
                    checking={checking.has(c.id)}
                    onAction={onAction}
                    onVisit={onVisit}
                  />
                ))}
                {list.length > LIST_LIMIT && (
                  <div className="empty">+{list.length - LIST_LIMIT} şirket daha — haritayı yakınlaştır.</div>
                )}
              </>
            )}
          </div>
        </aside>
      </main>

      {toast && (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          {toast.actionLabel && (
            <button
              type="button"
              onClick={() => {
                setToast(null);
                toast.action?.();
              }}
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Login({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/api/login", { method: "POST", body: { password } });
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Giriş başarısız");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <img src="/icon.svg" alt="" width={48} height={48} />
        <h1>İş Haritası</h1>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Şifre"
          autoComplete="current-password"
          required
          autoFocus
        />
        <button className="primary" type="submit" disabled={busy}>
          Giriş
        </button>
        <p className="err">{error}</p>
      </form>
    </div>
  );
}
