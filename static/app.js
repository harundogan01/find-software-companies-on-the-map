"use strict";

// ---------- sabitler ----------
const REGIONS = [
  ["Maslak", [41.100, 29.005, 41.122, 29.040]],
  ["Levent / 4.Levent", [41.066, 28.995, 41.095, 29.025]],
  ["Mecidiyeköy / Şişli", [41.054, 28.982, 41.073, 29.005]],
  ["Kağıthane", [41.068, 28.955, 41.095, 28.995]],
  ["Beşiktaş / Zincirlikuyu", [41.040, 28.995, 41.068, 29.020]],
  ["Kadıköy / Kozyatağı", [40.955, 29.020, 41.015, 29.110]],
  ["Ataşehir", [40.975, 29.090, 41.000, 29.135]],
  ["Ümraniye", [41.005, 29.090, 41.040, 29.140]],
  ["Yıldız Teknopark (Davutpaşa)", [41.018, 28.880, 41.032, 28.900]],
  ["Teknopark İstanbul (Pendik)", [40.903, 29.300, 40.925, 29.330]],
];

const FILTERS = [
  ["new", "Yeni", (c) => c.status === "new"],
  ["jobs", "🟢 İlan var", (c) => c.status === "new" && c.career_status === "jobs"],
  ["page", "🟡 Kariyer sayfası", (c) => c.status === "new" && c.career_status === "page"],
  ["applied", "✅ Başvurdum", (c) => c.status === "applied"],
  ["reviewed", "👀 İncelendi", (c) => c.status === "reviewed"],
  ["hidden", "🙈 Gizlenen", (c) => c.status === "hidden"],
  ["all", "Tümü", (c) => c.status !== "hidden"],
];

const CAREER = {
  jobs: ["var(--c-jobs)", "🟢 İlan var"],
  page: ["var(--c-page)", "🟡 Kariyer sayfası var"],
  none: ["var(--c-none)", "⚪ Kariyer sayfası bulunamadı"],
  checking: ["var(--c-check)", "⏳ Kontrol ediliyor…"],
  unknown: ["var(--c-check)", "❔ Henüz kontrol edilmedi"],
  error: ["var(--c-err)", "⚠️ Site açılamadı"],
  nosite: ["var(--c-err)", "🚫 Web sitesi yok"],
};
const STATUS_LABEL = { new: "Yeni", reviewed: "İncelendi", applied: "Başvuruldu", hidden: "Gizli" };

// ---------- durum ----------
const state = {
  companies: [],
  filter: localGet("filter") || "new",
  inView: localGet("inView") !== "0",
  focusId: null,
};
const markers = new Map();
const $ = (id) => document.getElementById(id);

function localGet(k) { try { return localStorage.getItem("ih." + k); } catch { return null; } }
function localSet(k, v) { try { localStorage.setItem("ih." + k, v); } catch { /* yok say */ } }

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
function safeUrl(u) {
  try { const x = new URL(u); return x.protocol === "http:" || x.protocol === "https:" ? x.href : null; } catch { return null; }
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || "GET",
    headers: opts.body ? { "Content-Type": "application/json" } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
  });
  if (res.status === 401 && path !== "/api/login") { showLogin(); throw new Error("Giriş gerekli"); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `Hata (${res.status})`);
  return data;
}

// ---------- harita ----------
const saved = (() => { try { return JSON.parse(localGet("view")); } catch { return null; } })();
const map = L.map("map", { zoomControl: true }).setView(saved?.c || [41.06, 29.02], saved?.z || 12);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
const layer = L.layerGroup().addTo(map);

map.on("moveend", () => {
  const c = map.getCenter();
  localSet("view", JSON.stringify({ c: [c.lat, c.lng], z: map.getZoom() }));
  if (state.inView) renderList();
});

function colorOf(c) {
  if (c.status === "applied") return "var(--c-applied)";
  if (c.status === "reviewed" || c.status === "hidden") return "var(--c-reviewed)";
  return (CAREER[c.career_status] || CAREER.unknown)[0];
}
function cssVar(v) {
  const m = /var\((--[^)]+)\)/.exec(v);
  return m ? getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() : v;
}

function renderMarkers() {
  layer.clearLayers();
  markers.clear();
  const pred = FILTERS.find((f) => f[0] === state.filter)[2];
  for (const c of state.companies) {
    if (c.lat == null || !pred(c)) continue;
    const isNew = c.status === "new";
    const m = L.circleMarker([c.lat, c.lon], {
      radius: isNew ? 8 : 6,
      color: "#fff", weight: 1.5,
      fillColor: cssVar(colorOf(c)), fillOpacity: isNew ? 0.95 : 0.7,
    });
    m.bindPopup(() => popupHtml(c));
    m.on("click", () => focusCard(c.id));
    m.addTo(layer);
    markers.set(c.id, m);
  }
}

function popupHtml(c) {
  const site = safeUrl(c.website);
  return `<b>${esc(c.name)}</b><br>${esc(c.category || "")}<br>
    ${(CAREER[c.career_status] || CAREER.unknown)[1]}<br>
    ${site ? `<a href="${esc(site)}" target="_blank" rel="noopener" data-visit="${c.id}">Siteyi aç ↗</a>` : ""}`;
}

// ---------- liste ----------
function visibleCompanies() {
  const pred = FILTERS.find((f) => f[0] === state.filter)[2];
  const b = map.getBounds();
  return state.companies.filter((c) => pred(c) && (!state.inView || (c.lat != null && b.contains([c.lat, c.lon]))));
}

function renderFilters() {
  const b = map.getBounds();
  const el = $("filters");
  el.innerHTML = FILTERS.map(([key, label, pred]) => {
    const n = state.companies.filter((c) => pred(c) && (!state.inView || (c.lat != null && b.contains([c.lat, c.lon])))).length;
    return `<button class="chip ${state.filter === key ? "active" : ""}" data-filter="${key}" role="tab">${label}<b>${n}</b></button>`;
  }).join("");
}

function sortKey(c) {
  const order = { jobs: 0, page: 1, checking: 2, unknown: 3, none: 4, error: 5, nosite: 6 };
  return (order[c.career_status] ?? 9);
}

function cardHtml(c) {
  const site = safeUrl(c.website);
  const career = safeUrl(c.career_url);
  const maps = safeUrl(c.maps_url) || (c.lat != null ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.name)}&query_place_id=${encodeURIComponent(c.place_id || "")}` : null);
  const [color, label] = CAREER[c.career_status] || CAREER.unknown;
  const btn = (act, text) => `<button data-act="${act}" data-id="${c.id}">${text}</button>`;
  const statusBtns = c.status === "new"
    ? btn("applied", "✅ Başvurdum") + btn("hidden", "🙈 Gizle") + btn("reviewed", "👀 İncelendi")
    : btn("new", "↺ Yeni'ye al") + (c.status !== "applied" ? btn("applied", "✅ Başvurdum") : "") + (c.status !== "hidden" ? btn("hidden", "🙈 Gizle") : "");
  return `<article class="card ${state.focusId === c.id ? "focus" : ""}" id="card-${c.id}">
    <h3 data-act="locate" data-id="${c.id}"><span class="dot" style="background:${colorOf(c)}"></span>${esc(c.name)}
      ${c.status !== "new" ? `<span class="badge">${STATUS_LABEL[c.status]}</span>` : ""}</h3>
    <div class="meta">${esc([c.category, c.address].filter(Boolean).join(" · "))}</div>
    <div class="career" style="--dot:${color}">${label}${c.career_info && !label.includes(c.career_info) ? ` — <span class="meta">${esc(c.career_info)}</span>` : ""}</div>
    ${c.note ? `<div class="note">📝 ${esc(c.note)}</div>` : ""}
    <div class="actions">
      ${career ? `<a class="go" href="${esc(career)}" target="_blank" rel="noopener" data-visit="${c.id}">💼 Kariyer ↗</a>` : ""}
      ${site ? `<a class="${career ? "" : "go"}" href="${esc(site)}" target="_blank" rel="noopener" data-visit="${c.id}">🌐 Site ↗</a>` : ""}
      ${maps ? `<a href="${esc(maps)}" target="_blank" rel="noopener">📍</a>` : ""}
      ${statusBtns}
      ${site ? btn("check", "🔄 Kontrol") : ""}
      ${btn("note", "📝")}
    </div>
  </article>`;
}

function renderList() {
  renderFilters();
  const items = visibleCompanies().sort((a, b) => sortKey(a) - sortKey(b) || a.name.localeCompare(b.name, "tr"));
  const el = $("list");
  if (!items.length) {
    el.innerHTML = `<div class="empty">${state.filter === "new"
      ? "Bu alanda yeni şirket yok.<br>Haritayı bir bölgeye getirip <b>“Bu alanı tara”</b>ya bas."
      : "Bu filtrede şirket yok."}</div>`;
    return;
  }
  const MAX = 300;
  el.innerHTML = items.slice(0, MAX).map(cardHtml).join("") +
    (items.length > MAX ? `<div class="empty">+${items.length - MAX} şirket daha — haritayı yakınlaştır.</div>` : "");
}

function render() { renderMarkers(); renderList(); }

function focusCard(id) {
  state.focusId = id;
  renderList();
  const el = $("card-" + id);
  if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ---------- işlemler ----------
function replaceCompany(updated) {
  const i = state.companies.findIndex((c) => c.id === updated.id);
  if (i >= 0) state.companies[i] = updated; else state.companies.push(updated);
}

async function setStatus(id, status, withUndo = true) {
  const prev = state.companies.find((c) => c.id === id)?.status;
  const updated = await api(`/api/companies/${id}`, { method: "PATCH", body: { status } });
  replaceCompany(updated);
  render();
  if (withUndo && prev && prev !== status) {
    toast(`${esc(updated.name)} → ${STATUS_LABEL[status]}`, "Geri al", () => setStatus(id, prev, false));
  }
}

async function markVisited(id) {
  const c = state.companies.find((x) => x.id === id);
  if (!c || c.status !== "new") return;
  const updated = await api(`/api/companies/${id}/visit`, { method: "POST" });
  replaceCompany(updated);
  // Sekme açılırken listenin kaymaması için kısa bir gecikme
  setTimeout(render, 300);
  toast(`${esc(c.name)} incelendi olarak işaretlendi`, "Geri al", () => setStatus(id, "new", false));
}

document.addEventListener("click", async (e) => {
  const visit = e.target.closest("[data-visit]");
  if (visit) { markVisited(Number(visit.dataset.visit)).catch((err) => toast(esc(err.message))); return; }

  const chip = e.target.closest("[data-filter]");
  if (chip) { state.filter = chip.dataset.filter; localSet("filter", state.filter); state.focusId = null; render(); return; }

  const b = e.target.closest("[data-act]");
  if (!b) return;
  const id = Number(b.dataset.id);
  const act = b.dataset.act;
  try {
    if (act === "locate") {
      const c = state.companies.find((x) => x.id === id);
      if (c?.lat != null) { map.setView([c.lat, c.lon], Math.max(map.getZoom(), 16)); markers.get(id)?.openPopup(); }
      state.focusId = id;
    } else if (["new", "reviewed", "applied", "hidden"].includes(act)) {
      await setStatus(id, act);
    } else if (act === "check") {
      b.disabled = true; b.textContent = "⏳";
      const updated = await api(`/api/companies/${id}/check`, { method: "POST" });
      replaceCompany(updated); render();
    } else if (act === "note") {
      const c = state.companies.find((x) => x.id === id);
      const note = prompt(`${c.name} için not:`, c.note || "");
      if (note === null) return;
      replaceCompany(await api(`/api/companies/${id}`, { method: "PATCH", body: { note } }));
      render();
    }
  } catch (err) { toast(esc(err.message)); }
});

$("inView").checked = state.inView;
$("inView").addEventListener("change", (e) => { state.inView = e.target.checked; localSet("inView", state.inView ? "1" : "0"); renderList(); });

$("region").innerHTML += REGIONS.map(([name], i) => `<option value="${i}">${esc(name)}</option>`).join("");
$("region").addEventListener("change", (e) => {
  const r = REGIONS[Number(e.target.value)];
  if (r) { const [s, w, n, ea] = r[1]; map.fitBounds([[s, w], [n, ea]]); }
  e.target.value = "";
});

$("scanBtn").addEventListener("click", async () => {
  const query = $("query").value.trim();
  if (query.length < 2) { toast("Ne aranacağını yaz (ör. yazılım firması)"); return; }
  if (map.getZoom() < 13 && !confirm("Alan çok geniş: Google bir aramada en fazla 60 sonuç verir, çoğu şirket kaçabilir.\nDaha iyi sonuç için yakınlaştır. Yine de taransın mı?")) return;
  const b = map.getBounds();
  const pages = Number($("pages").value);
  const btn = $("scanBtn");
  btn.disabled = true; btn.textContent = "⏳ Taranıyor…";
  try {
    const r = await api("/api/scan", { method: "POST", body: { query, pages, bbox: [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()] } });
    showUsage(r.usage);
    let msg = `${r.found} şirket bulundu: <b>${r.new} yeni</b>, ${r.known} zaten biliniyordu (${r.requests} istek).`;
    if (r.warning) msg += `<br>⚠️ ${esc(r.warning)}`;
    else if (r.hasMore) msg += "<br>Bu alanda daha fazla sonuç var; haritayı yakınlaştırıp parça parça tara.";
    toast(msg, null, null, 9000);
    if (state.filter !== "new") { state.filter = "new"; localSet("filter", "new"); }
    await load();
    pollChecks();
  } catch (err) {
    toast("⚠️ " + esc(err.message), null, null, 9000);
  } finally {
    btn.disabled = false; btn.innerHTML = '🔎<span class="scan-label"> Bu alanı tara</span>';
  }
});

let pollTimer = null;
function pollChecks(round = 0) {
  clearTimeout(pollTimer);
  if (!state.companies.some((c) => c.career_status === "checking") || round > 30) return;
  pollTimer = setTimeout(async () => { await load(); pollChecks(round + 1); }, 4000);
}

// ---------- kullanım / bildirim / giriş ----------
function showUsage(u) {
  if (!u) return;
  const el = $("usage");
  el.innerHTML = `Bu ay ${u.month}/${u.monthlyLimit}<span class="long"> istek · bugün ${u.today}</span>`;
  el.classList.toggle("warn", u.month >= u.monthlyLimit * 0.8);
}

let toastTimer = null;
function toast(html, actionLabel, action, ms = 6000) {
  const el = $("toast");
  el.innerHTML = `<span>${html}</span>` + (actionLabel ? `<button type="button">${esc(actionLabel)}</button>` : "");
  el.hidden = false;
  if (actionLabel) el.querySelector("button").onclick = () => { el.hidden = true; action(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

function showLogin() { $("login").hidden = false; $("password").focus(); }
$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/login", { method: "POST", body: { password: $("password").value } });
    $("login").hidden = true; $("loginErr").textContent = "";
    start();
  } catch (err) { $("loginErr").textContent = err.message; }
});
$("logoutBtn").addEventListener("click", async () => { await api("/api/logout", { method: "POST" }); location.reload(); });

async function load() {
  state.companies = await api("/api/companies");
  render();
}

async function start() {
  await load();
  showUsage(await api("/api/usage"));
  pollChecks();
}

(async () => {
  const me = await api("/api/me");
  $("logoutBtn").hidden = !me.needPassword;
  if (!me.authed) { showLogin(); return; }
  start().catch((err) => toast(esc(err.message)));
})();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
