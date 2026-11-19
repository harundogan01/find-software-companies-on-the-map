"""İş Haritası - İstanbul'daki şirketleri tarayıp incelenenleri gizleyen uygulama."""
import hmac
import json
import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import BackgroundTasks, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, select
from starlette.middleware.sessions import SessionMiddleware

from . import career
from .db import companies, engine, init_db, now, scans
from .matching import domain_of, same_company
from .places import PlacesError, search_page
from .usage_guard import LimitReached, stats

ROOT = Path(__file__).resolve().parent.parent
STATIC = ROOT / "static"
SEED = Path(__file__).resolve().parent / "seed.json"
APP_PASSWORD = os.environ.get("APP_PASSWORD", "")
STATUSES = {"new", "reviewed", "applied", "hidden"}


def seed_if_empty() -> None:
    with engine.begin() as c:
        if c.execute(select(func.count()).select_from(companies)).scalar():
            return
        if not SEED.exists():
            return
        rows = json.loads(SEED.read_text(encoding="utf-8"))
        c.execute(companies.insert(), [
            {
                "name": r["name"], "lat": r["lat"], "lon": r["lon"],
                "address": r.get("address"), "region": r.get("region"),
                "source": r.get("source", "import"), "status": "reviewed",
                "career_status": "unknown", "created_at": now(), "updated_at": now(),
            }
            for r in rows
        ])


@asynccontextmanager
async def lifespan(_app):
    init_db()
    seed_if_empty()
    yield


app = FastAPI(title="İş Haritası", lifespan=lifespan)
app.add_middleware(
    SessionMiddleware,
    secret_key=os.environ.get("SECRET_KEY") or secrets.token_hex(32),
    max_age=60 * 60 * 24 * 90,
    same_site="lax",
    https_only=os.environ.get("HTTPS_ONLY", "") == "1",
)


@app.middleware("http")
async def require_login(request: Request, call_next):
    path = request.url.path
    if APP_PASSWORD and path.startswith("/api/") and path not in ("/api/login", "/api/me"):
        if not request.session.get("ok"):
            return JSONResponse({"detail": "Giriş gerekli"}, status_code=401)
    return await call_next(request)


# ---------- giriş ----------
class LoginBody(BaseModel):
    password: str


@app.get("/api/me")
def me(request: Request):
    return {"authed": (not APP_PASSWORD) or bool(request.session.get("ok")), "needPassword": bool(APP_PASSWORD)}


@app.post("/api/login")
def login(body: LoginBody, request: Request):
    if not APP_PASSWORD or hmac.compare_digest(body.password, APP_PASSWORD):
        request.session["ok"] = True
        return {"ok": True}
    raise HTTPException(401, "Şifre yanlış")


@app.post("/api/logout")
def logout(request: Request):
    request.session.clear()
    return {"ok": True}


# ---------- şirketler ----------
def row_dict(r) -> dict:
    d = dict(r._mapping)
    for k in ("created_at", "updated_at", "career_checked_at"):
        if d.get(k):
            d[k] = d[k].isoformat()
    return d


@app.get("/api/companies")
def list_companies(bbox: str | None = None):
    q = select(companies)
    if bbox:
        try:
            s, w, n, e = (float(x) for x in bbox.split(","))
        except ValueError:
            raise HTTPException(400, "bbox hatalı")
        q = q.where(and_(companies.c.lat >= s, companies.c.lat <= n, companies.c.lon >= w, companies.c.lon <= e))
    with engine.connect() as c:
        rows = c.execute(q.order_by(companies.c.updated_at.desc()).limit(3000)).fetchall()
    return [row_dict(r) for r in rows]


@app.get("/api/stats")
def get_stats():
    with engine.connect() as c:
        by_status = dict(c.execute(select(companies.c.status, func.count()).group_by(companies.c.status)).fetchall())
        by_career = dict(
            c.execute(
                select(companies.c.career_status, func.count())
                .where(companies.c.status == "new")
                .group_by(companies.c.career_status)
            ).fetchall()
        )
    return {"status": by_status, "careerOfNew": by_career, "usage": stats()}


class CompanyPatch(BaseModel):
    status: str | None = None
    note: str | None = Field(default=None, max_length=2000)


def _get(cid: int) -> dict:
    with engine.connect() as c:
        r = c.execute(select(companies).where(companies.c.id == cid)).first()
    if not r:
        raise HTTPException(404, "Şirket bulunamadı")
    return row_dict(r)


@app.patch("/api/companies/{cid}")
def patch_company(cid: int, body: CompanyPatch):
    values = {}
    if body.status is not None:
        if body.status not in STATUSES:
            raise HTTPException(400, "Geçersiz durum")
        values["status"] = body.status
    if body.note is not None:
        values["note"] = body.note
    if values:
        values["updated_at"] = now()
        with engine.begin() as c:
            c.execute(companies.update().where(companies.c.id == cid).values(**values))
    return _get(cid)


@app.post("/api/companies/{cid}/visit")
def visit_company(cid: int):
    """Siteye/kariyer sayfasına tıklandığında: yeni ise 'incelendi' yap."""
    with engine.begin() as c:
        c.execute(
            companies.update()
            .where(and_(companies.c.id == cid, companies.c.status == "new"))
            .values(status="reviewed", updated_at=now())
        )
    return _get(cid)


def save_career(cid: int, res: dict) -> None:
    with engine.begin() as c:
        c.execute(
            companies.update().where(companies.c.id == cid).values(
                career_status=res["career_status"], career_url=res.get("career_url"),
                career_info=res.get("career_info"), career_checked_at=now(),
            )
        )


@app.post("/api/companies/{cid}/check")
async def check_company(cid: int):
    comp = _get(cid)
    res = await career.check_site(comp.get("website"))
    save_career(cid, res)
    return _get(cid)


# ---------- tarama ----------
class ScanBody(BaseModel):
    query: str = Field(min_length=2, max_length=120)
    bbox: list[float] = Field(min_length=4, max_length=4)  # güney, batı, kuzey, doğu
    pages: int = Field(default=1, ge=1, le=3)


def upsert_place(c, p: dict) -> tuple[int, bool]:
    """Google sonucunu kaydeder. (id, yeni_mi) döner."""
    pid = p["id"]
    name = p.get("displayName", {}).get("text") or "(isimsiz)"
    lat = p.get("location", {}).get("latitude")
    lon = p.get("location", {}).get("longitude")
    website = p.get("websiteUri")
    dom = domain_of(website)
    data = {
        "address": p.get("formattedAddress"), "website": website, "domain": dom,
        "phone": p.get("nationalPhoneNumber"), "maps_url": p.get("googleMapsUri"),
        "category": (p.get("primaryTypeDisplayName") or {}).get("text"),
    }

    existing = c.execute(select(companies).where(companies.c.place_id == pid)).first()
    if not existing and dom:
        existing = c.execute(select(companies).where(companies.c.domain == dom)).first()
    if not existing and lat is not None:
        near = c.execute(
            select(companies).where(and_(
                companies.c.lat.between(lat - 0.03, lat + 0.03),
                companies.c.lon.between(lon - 0.04, lon + 0.04),
            ))
        ).fetchall()
        existing = next((r for r in near if same_company(name, lat, lon, r.name, r.lat, r.lon)), None)

    if existing:
        e = existing._mapping
        fill = {k: v for k, v in data.items() if v and not e.get(k)}
        if not e.get("place_id"):
            fill["place_id"] = pid
            fill["lat"], fill["lon"] = lat, lon
        if fill:
            fill["updated_at"] = now()
            c.execute(companies.update().where(companies.c.id == e["id"]).values(**fill))
        return e["id"], False

    res = c.execute(companies.insert().values(
        place_id=pid, name=name, lat=lat, lon=lon, source="google", status="new",
        career_status="unknown" if website else "nosite",
        career_info=None if website else "Web sitesi yok",
        created_at=now(), updated_at=now(), **data,
    ))
    return res.inserted_primary_key[0], True


@app.post("/api/scan")
async def scan(body: ScanBody, background: BackgroundTasks):
    s, w, n, e = body.bbox
    if not (s < n and w < e):
        raise HTTPException(400, "Alan hatalı")
    requests_used = found = 0
    new_ids: list[int] = []
    token = None
    error = None
    async with httpx.AsyncClient() as client:
        for _ in range(body.pages):
            try:
                data = await search_page(client, body.query, body.bbox, token)
            except LimitReached as ex:
                error = str(ex)
                break
            except (PlacesError, httpx.HTTPError) as ex:
                error = str(ex)
                break
            requests_used += 1
            places = [p for p in data.get("places", []) if p.get("businessStatus") != "CLOSED_PERMANENTLY"]
            found += len(places)
            with engine.begin() as c:
                for p in places:
                    cid, is_new = upsert_place(c, p)
                    if is_new:
                        new_ids.append(cid)
            token = data.get("nextPageToken")
            if not token:
                break

    with engine.begin() as c:
        c.execute(scans.insert().values(
            query=body.query, bbox=",".join(f"{x:.5f}" for x in body.bbox),
            requests=requests_used, found=found, new=len(new_ids), created_at=now(),
        ))
        to_check = [
            (r.id, r.website) for r in c.execute(
                select(companies.c.id, companies.c.website).where(companies.c.id.in_(new_ids))
            ) if r.website
        ]
        if to_check:
            c.execute(companies.update().where(companies.c.id.in_([i for i, _ in to_check])).values(career_status="checking"))
    if to_check:
        background.add_task(career.check_many, to_check, save_career)

    if error and not requests_used:
        raise HTTPException(429 if "sınır" in error else 502, error)
    return {
        "requests": requests_used, "found": found, "new": len(new_ids),
        "known": found - len(new_ids), "hasMore": bool(token), "warning": error, "usage": stats(),
    }


@app.get("/api/usage")
def get_usage():
    return stats()


# ---------- arayüz ----------
app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")


@app.get("/manifest.webmanifest")
def manifest():
    return FileResponse(STATIC / "manifest.webmanifest", media_type="application/manifest+json")


@app.get("/sw.js")
def service_worker():
    return FileResponse(STATIC / "sw.js", media_type="application/javascript")
