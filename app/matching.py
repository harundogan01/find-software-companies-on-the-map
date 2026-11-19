"""Aynı şirketi farklı kaynaklarda tanımak için yardımcılar."""
import html
import math
import re
from urllib.parse import urlparse

_TR = str.maketrans("ıİşŞğĞüÜöÖçÇ", "iissgguuoocc")

# İsim karşılaştırmasında anlamsız olan genel kelimeler
STOP = {
    "yazilim", "bilisim", "teknoloji", "teknolojileri", "teknolojisi", "as", "ltd", "sti",
    "tic", "san", "ve", "hizmetleri", "bilgi", "sirketi", "anonim", "limited", "software",
    "technology", "technologies", "tech", "web", "tasarim", "danismanlik", "cozumleri",
    "sistemleri", "bilgisayar", "istanbul", "genel", "mudurlugu", "a", "s", "inc", "co",
    "solutions", "digital", "dijital", "ajans", "ajansi", "sube", "subesi", "merkez",
}

# Paylaşılan alan adları: farklı şirketler aynı alan adını kullanır, eşleştirmede kullanılmaz
GENERIC_DOMAINS = {
    "instagram.com", "facebook.com", "linkedin.com", "tr.linkedin.com", "twitter.com", "x.com",
    "linktr.ee", "sites.google.com", "business.site", "wa.me", "youtube.com", "google.com",
    "goo.gl", "bit.ly", "wixsite.com", "blogspot.com", "github.io", "t.me",
}


def norm(text: str) -> str:
    text = html.unescape(text or "").replace("i̇", "i").translate(_TR).lower()
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def tokens(name: str) -> set[str]:
    return {w for w in norm(name).split() if w not in STOP and len(w) > 1}


def domain_of(url: str | None) -> str | None:
    if not url:
        return None
    if "//" not in url:
        url = "//" + url
    try:
        host = (urlparse(url).hostname or "").lower()
    except ValueError:
        return None
    if host.startswith("www."):
        host = host[4:]
    if not host or host in GENERIC_DOMAINS or any(host.endswith("." + g) for g in GENERIC_DOMAINS):
        return None
    return host


def distance_m(lat1, lon1, lat2, lon2) -> float:
    if None in (lat1, lon1, lat2, lon2):
        return math.inf
    r = 6371000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def same_company(name_a, lat_a, lon_a, name_b, lat_b, lon_b) -> bool:
    """İsimde ortak ayırt edici kelime + yakın konum => aynı şirket."""
    ta, tb = tokens(name_a), tokens(name_b)
    if not ta or not tb:
        return False
    d = distance_m(lat_a, lon_a, lat_b, lon_b)
    if ta == tb and d < 3000:
        return True
    return bool(ta & tb) and d < 400
