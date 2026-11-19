"""Şirket sitesinde kariyer sayfası ve açık ilan arar (tahmini)."""
import asyncio
import ipaddress
import re
import socket
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup

UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/130.0 Safari/537.36"
)
MAX_BYTES = 2_000_000

CAREER_RE = re.compile(
    r"kariyer|career|\bjobs?\b|iş ilan|is-ilan|insan kaynak|insan-kaynak|human resources|"
    r"join us|join-us|bize katıl|bize-katil|ekibimize katıl|açık pozisyon|acik-pozisyon|"
    r"work with us|we.?re hiring|hiring|çalışma fırsat|calisma-firsat|staj",
    re.I,
)

# Bilinen ilan sistemleri (ATS) ve iş siteleri
ATS_HOSTS = (
    "kariyer.net", "workable.com", "lever.co", "greenhouse.io", "teamtailor.com",
    "smartrecruiters.com", "recruitee.com", "breezy.hr", "bamboohr.com", "personio.",
    "ashbyhq.com", "eleman.net", "secretcv.com", "yenibiris.com", "peoplise.com",
    "hrpeak.com", "isbul.net", "jobvite.com", "workday", "successfactors", "icims.com",
    "join.com", "hirehive", "homerun.co", "pinpointhq.com",
)

NO_JOBS_RE = re.compile(
    r"(şu ?an(da)?|şimdilik|halihazırda)[^.]{0,50}(açık )?(pozisyon|ilan)[^.]{0,40}(bulunma|yok)|"
    r"açık (pozisyon|ilan)(umuz|ımız)? (bulunmamaktadır|yoktur|yok)|"
    r"no (current )?(open )?(positions|openings|vacancies|jobs)|there are no open|currently no open|"
    r"no job openings",
    re.I,
)

# İlan detayına giden link kalıpları
JOB_LINK_RE = re.compile(
    r"/(jobs?|ilan(lar)?|is-ilani|pozisyon(lar)?|positions?|openings?|vacanc(y|ies)|apply|basvur)/[^/?#]+|"
    r"apply\.workable\.com/[^/]+/j/|jobs\.lever\.co/[^/]+/[0-9a-f-]{8,}|"
    r"greenhouse\.io/.+/jobs/\d+|teamtailor\.com/jobs/\d+|kariyer\.net/is-ilani/",
    re.I,
)

FALLBACK_PATHS = ("/kariyer", "/careers", "/career", "/insan-kaynaklari", "/tr/kariyer", "/en/careers")


def _is_public_host(host: str) -> bool:
    """Sunucunun iç ağına istek atılmasını engeller."""
    try:
        ip = ipaddress.ip_address(host)
        return ip.is_global
    except ValueError:
        pass
    if host in ("localhost",) or host.endswith(".local") or host.endswith(".internal"):
        return False
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        return True  # DNS'i proxy çözüyor olabilir; çözülemiyorsa iç ağ da değildir
    return all(ipaddress.ip_address(i[4][0]).is_global for i in infos)


async def _guard(request: httpx.Request) -> None:
    if request.url.scheme not in ("http", "https") or not _is_public_host(request.url.host):
        raise httpx.RequestError("Engellenen adres", request=request)


def make_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(
        follow_redirects=True,
        timeout=httpx.Timeout(12.0, connect=8.0),
        headers={"User-Agent": UA, "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8"},
        event_hooks={"request": [_guard]},
        max_redirects=6,
    )


async def _fetch(client: httpx.AsyncClient, url: str) -> tuple[str, str] | None:
    """(son URL, HTML) döner; HTML değilse veya hata olursa None."""
    try:
        async with client.stream("GET", url) as r:
            if r.status_code >= 400:
                return None
            ctype = r.headers.get("content-type", "")
            if "html" not in ctype and ctype:
                return None
            chunks, size = [], 0
            async for chunk in r.aiter_bytes():
                chunks.append(chunk)
                size += len(chunk)
                if size > MAX_BYTES:
                    break
            raw = b"".join(chunks)
            enc = r.charset_encoding or "utf-8"
            try:
                text = raw.decode(enc, errors="replace")
            except LookupError:
                text = raw.decode("utf-8", errors="replace")
            return str(r.url), text
    except (httpx.HTTPError, ValueError):
        return None


def _is_ats(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return any(a in host for a in ATS_HOSTS) or "linkedin.com" in host and "/jobs" in url


def find_career_links(base_url: str, html: str) -> list[tuple[int, str]]:
    """Ana sayfadaki kariyer linklerini puanlayarak döner (yüksek puan önce)."""
    soup = BeautifulSoup(html, "html.parser")
    found: dict[str, int] = {}
    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        if href.startswith(("mailto:", "tel:", "javascript:", "#")):
            continue
        url = urljoin(base_url, href)
        text = " ".join(a.get_text(" ").split())[:80]
        score = 0
        if _is_ats(url):
            score = 3
        elif CAREER_RE.search(text):
            score = 2
        elif CAREER_RE.search(urlparse(url).path):
            score = 1
        if score:
            found[url] = max(found.get(url, 0), score)
    return sorted(((s, u) for u, s in found.items()), reverse=True)


def analyze_career_page(url: str, html: str) -> tuple[str, str]:
    """(career_status, açıklama) döner: jobs | page."""
    soup = BeautifulSoup(html, "html.parser")
    for t in soup(["script", "style", "noscript"]):
        t.decompose()
    text = " ".join(soup.get_text(" ").split())
    if NO_JOBS_RE.search(text):
        return "page", "Sayfada şu an açık pozisyon olmadığı yazıyor"
    jobs = set()
    for a in soup.find_all("a", href=True):
        full = urljoin(url, a["href"])
        if JOB_LINK_RE.search(full):
            jobs.add(full.split("#")[0].rstrip("/"))
    jobs.discard(url.rstrip("/"))
    if jobs:
        return "jobs", f"{len(jobs)} ilan linki bulundu (tahmini)"
    return "page", "Kariyer sayfası var, ilanlar sayfada görünmüyor (ATS içinde olabilir)"


async def check_site(website: str | None) -> dict:
    """Bir şirket sitesini kontrol eder; career_status/url/info döner."""
    if not website:
        return {"career_status": "nosite", "career_url": None, "career_info": "Web sitesi yok"}
    async with make_client() as client:
        home = await _fetch(client, website)
        if not home:
            return {"career_status": "error", "career_url": None, "career_info": "Site açılamadı"}
        home_url, home_html = home
        links = find_career_links(home_url, home_html)

        candidates = [u for _, u in links[:3]]
        if not candidates:
            root = f"{urlparse(home_url).scheme}://{urlparse(home_url).netloc}"
            for path in FALLBACK_PATHS:
                res = await _fetch(client, root + path)
                if res and res[0].rstrip("/") != home_url.rstrip("/") and CAREER_RE.search(res[1][:200000]):
                    candidates = [res[0]]
                    break
        if not candidates:
            return {"career_status": "none", "career_url": None, "career_info": "Kariyer sayfası bulunamadı"}

        best = candidates[0]
        host = (urlparse(best).hostname or "").lower()
        if "linkedin.com" in host:
            return {"career_status": "page", "career_url": best, "career_info": "LinkedIn iş ilanları sayfası"}
        page = await _fetch(client, best)
        if not page:
            return {"career_status": "page", "career_url": best, "career_info": "Kariyer linki var, sayfa açılamadı"}
        status, info = analyze_career_page(page[0], page[1])
        if status == "page":
            # Kariyer sayfası bir ilan sistemine (ATS) yönlendiriyorsa onu da dene
            ats = [u for s, u in find_career_links(page[0], page[1]) if s == 3 and u != best]
            if ats:
                sub = await _fetch(client, ats[0])
                if sub:
                    s2, i2 = analyze_career_page(sub[0], sub[1])
                    if s2 == "jobs":
                        return {"career_status": s2, "career_url": ats[0], "career_info": i2}
                return {"career_status": "page", "career_url": ats[0], "career_info": "İlan sistemi linki bulundu: " + (urlparse(ats[0]).hostname or "")}
        return {"career_status": status, "career_url": page[0], "career_info": info}


async def check_many(items: list[tuple[int, str | None]], save, concurrency: int = 5) -> None:
    sem = asyncio.Semaphore(concurrency)

    async def one(cid, site):
        async with sem:
            try:
                res = await asyncio.wait_for(check_site(site), timeout=60)
            except Exception:  # noqa: BLE001 - tek site hatası diğerlerini durdurmasın
                res = {"career_status": "error", "career_url": None, "career_info": "Kontrol sırasında hata"}
            save(cid, res)

    await asyncio.gather(*(one(c, s) for c, s in items))
