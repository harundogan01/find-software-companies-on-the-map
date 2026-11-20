/** Şirket sitesinde kariyer sayfası ve açık ilan arar. Sonuçlar tahminidir. */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import * as cheerio from "cheerio";
import type { CareerResult } from "./types";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const MAX_BYTES = 2_000_000;
/** Netlify fonksiyonları ~10 sn'de kesilir; bir şirketin kontrolü bu bütçeyi aşmaz. */
const BUDGET_MS = 8000;

const CAREER_RE =
  /kariyer|career|\bjobs?\b|iş ilan|is-ilan|insan kaynak|insan-kaynak|human resources|join us|join-us|bize katıl|bize-katil|ekibimize katıl|açık pozisyon|acik-pozisyon|work with us|we.?re hiring|hiring|çalışma fırsat|calisma-firsat|staj/i;

/** Bilinen ilan sistemleri (ATS) ve iş siteleri. */
const ATS_HOSTS = [
  "kariyer.net", "workable.com", "lever.co", "greenhouse.io", "teamtailor.com", "smartrecruiters.com",
  "recruitee.com", "breezy.hr", "bamboohr.com", "personio.", "ashbyhq.com", "eleman.net", "secretcv.com",
  "yenibiris.com", "peoplise.com", "hrpeak.com", "isbul.net", "jobvite.com", "workday", "successfactors",
  "icims.com", "join.com", "hirehive", "homerun.co", "pinpointhq.com",
];

const NO_JOBS_RE =
  /(şu ?an(da)?|şimdilik|halihazırda)[^.]{0,50}(açık )?(pozisyon|ilan)[^.]{0,40}(bulunma|yok)|açık (pozisyon|ilan)(umuz|ımız)? (bulunmamaktadır|yoktur|yok)|no (current )?(open )?(positions|openings|vacancies|jobs)|there are no open|currently no open|no job openings/i;

/** İlan detayına giden link kalıpları. */
const JOB_LINK_RE =
  /\/(jobs?|ilan(lar)?|is-ilani|pozisyon(lar)?|positions?|openings?|vacanc(y|ies)|apply|basvur)\/[^/?#]+|apply\.workable\.com\/[^/]+\/j\/|jobs\.lever\.co\/[^/]+\/[0-9a-f-]{8,}|greenhouse\.io\/.+\/jobs\/\d+|teamtailor\.com\/jobs\/\d+|kariyer\.net\/is-ilani\//i;

const FALLBACK_PATHS = ["/kariyer", "/careers", "/career", "/insan-kaynaklari"];

export interface Fetched {
  url: string;
  html: string;
}
export type Fetcher = (url: string, timeoutMs: number) => Promise<Fetched | null>;

// ---------- güvenli indirme ----------

function isPrivateIp(ip: string): boolean {
  if (ip.startsWith("::ffff:")) return isPrivateIp(ip.slice(7));
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80");
}

/** Sunucunun iç ağına istek atılmasını engeller. */
async function isPublicUrl(raw: string): Promise<boolean> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (isIP(host)) return !isPrivateIp(host);
  try {
    const addrs = await lookup(host, { all: true });
    return addrs.every((a) => !isPrivateIp(a.address));
  } catch {
    return true; // çözülemeyen ad iç ağ adresi değildir; istek zaten başarısız olur
  }
}

function charsetOf(contentType: string | null, head: string): string {
  const m = /charset=["']?([\w-]+)/i.exec(contentType ?? "") ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(head);
  return (m?.[1] ?? "utf-8").toLowerCase();
}

export const defaultFetcher: Fetcher = async (start, timeoutMs) => {
  const signal = AbortSignal.timeout(Math.max(500, timeoutMs));
  let url = start;
  try {
    for (let hop = 0; hop < 6; hop++) {
      if (!(await isPublicUrl(url))) return null;
      const res = await fetch(url, {
        redirect: "manual",
        signal,
        headers: { "User-Agent": UA, "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8", Accept: "text/html,*/*;q=0.8" },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        url = new URL(res.headers.get("location")!, url).href;
        await res.body?.cancel();
        continue;
      }
      const ctype = res.headers.get("content-type");
      if (!res.ok || (ctype && !ctype.includes("html")) || !res.body) {
        await res.body?.cancel();
        return null;
      }
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (size < MAX_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
      }
      await reader.cancel().catch(() => {});
      const bytes = Buffer.concat(chunks);
      const enc = charsetOf(ctype, bytes.subarray(0, 2048).toString("latin1"));
      let html: string;
      try {
        html = new TextDecoder(enc).decode(bytes);
      } catch {
        html = new TextDecoder("utf-8").decode(bytes);
      }
      return { url, html };
    }
  } catch {
    return null;
  }
  return null;
};

// ---------- sayfa analizi ----------

function isAts(url: string): boolean {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return ATS_HOSTS.some((a) => host.includes(a)) || (host.includes("linkedin.com") && url.includes("/jobs"));
}

/** Sayfadaki kariyer linklerini puanlayarak döner (yüksek puan önce). 3: ilan sistemi, 2: link metni, 1: adres. */
export function findCareerLinks(baseUrl: string, html: string): [number, string][] {
  const $ = cheerio.load(html);
  const found = new Map<string, number>();
  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") ?? "").trim();
    if (!href || /^(mailto:|tel:|javascript:|#)/i.test(href)) return;
    let url: string;
    try {
      url = new URL(href, baseUrl).href;
    } catch {
      return;
    }
    const text = $(el).text().replace(/\s+/g, " ").trim().slice(0, 80);
    let score = 0;
    if (isAts(url)) score = 3;
    else if (CAREER_RE.test(text)) score = 2;
    else if (CAREER_RE.test(new URL(url).pathname)) score = 1;
    if (score) found.set(url, Math.max(found.get(url) ?? 0, score));
  });
  return [...found.entries()].map(([u, s]): [number, string] => [s, u]).sort((a, b) => b[0] - a[0]);
}

/** Kariyer sayfasında ilan var mı? */
export function analyzeCareerPage(url: string, html: string): { status: "jobs" | "page"; info: string } {
  const $ = cheerio.load(html);
  $("script, style, noscript").remove();
  const text = $("body").text().replace(/\s+/g, " ") || $.root().text().replace(/\s+/g, " ");
  if (NO_JOBS_RE.test(text)) return { status: "page", info: "Sayfada şu an açık pozisyon olmadığı yazıyor" };
  const self = url.split("#")[0].replace(/\/$/, "");
  const jobs = new Set<string>();
  $("a[href]").each((_, el) => {
    try {
      const full = new URL($(el).attr("href") ?? "", url).href.split("#")[0].replace(/\/$/, "");
      if (full !== self && JOB_LINK_RE.test(full)) jobs.add(full);
    } catch {
      /* geçersiz link */
    }
  });
  if (jobs.size) return { status: "jobs", info: `${jobs.size} ilan linki bulundu (tahmini)` };
  return { status: "page", info: "Kariyer sayfası var, ilanlar sayfada görünmüyor (ilan sisteminde olabilir)" };
}

/** Bir şirket sitesini kontrol eder. */
export async function checkSite(website: string | null, fetcher: Fetcher = defaultFetcher): Promise<CareerResult> {
  if (!website) return { career_status: "nosite", career_url: null, career_info: "Web sitesi yok" };
  const deadline = Date.now() + BUDGET_MS;
  const left = () => deadline - Date.now();

  const home = await fetcher(website, Math.min(4000, left()));
  if (!home) return { career_status: "error", career_url: null, career_info: "Site açılamadı" };

  let candidates = findCareerLinks(home.url, home.html).slice(0, 3).map(([, u]) => u);
  let careerPage: Fetched | null = null;
  if (!candidates.length) {
    const root = new URL(home.url).origin;
    for (const path of FALLBACK_PATHS) {
      if (left() < 1500) break;
      const res = await fetcher(root + path, Math.min(2000, left()));
      if (res && res.url.replace(/\/$/, "") !== home.url.replace(/\/$/, "") && CAREER_RE.test(res.html.slice(0, 200_000))) {
        candidates = [res.url];
        careerPage = res;
        break;
      }
    }
  }
  if (!candidates.length) return { career_status: "none", career_url: null, career_info: "Kariyer sayfası bulunamadı" };

  const best = candidates[0];
  if (/linkedin\.com/i.test(new URL(best).hostname)) {
    return { career_status: "page", career_url: best, career_info: "LinkedIn iş ilanları sayfası" };
  }
  careerPage ??= left() > 800 ? await fetcher(best, Math.min(3500, left())) : null;
  if (!careerPage) return { career_status: "page", career_url: best, career_info: "Kariyer linki var, sayfa açılamadı" };

  const result = analyzeCareerPage(careerPage.url, careerPage.html);
  if (result.status === "page") {
    // Kariyer sayfası bir ilan sistemine yönlendiriyorsa onu da dene
    const ats = findCareerLinks(careerPage.url, careerPage.html).find(([s, u]) => s === 3 && u !== best)?.[1];
    if (ats) {
      const sub = left() > 800 ? await fetcher(ats, left()) : null;
      if (sub) {
        const r2 = analyzeCareerPage(sub.url, sub.html);
        if (r2.status === "jobs") return { career_status: "jobs", career_url: ats, career_info: r2.info };
      }
      return { career_status: "page", career_url: ats, career_info: `İlan sistemi linki bulundu: ${new URL(ats).hostname}` };
    }
  }
  return { career_status: result.status, career_url: careerPage.url, career_info: result.info };
}
