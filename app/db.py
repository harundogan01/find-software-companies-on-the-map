"""Veritabanı: yerelde SQLite, sunucuda DATABASE_URL ile PostgreSQL."""
import datetime as dt
import os

from sqlalchemy import (
    Column, DateTime, Float, Integer, MetaData, String, Table, Text, create_engine,
)


def _db_url() -> str:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        os.makedirs("data", exist_ok=True)
        return "sqlite:///data/is-haritasi.db"
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


DB_URL = _db_url()
engine = create_engine(
    DB_URL,
    pool_pre_ping=True,
    connect_args={"check_same_thread": False} if DB_URL.startswith("sqlite") else {},
)
meta = MetaData()


def now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)


# status: new | reviewed | applied | hidden
# career_status: unknown | checking | nosite | none | page | jobs | error
companies = Table(
    "companies", meta,
    Column("id", Integer, primary_key=True),
    Column("place_id", String(255), unique=True, nullable=True),
    Column("name", String(500), nullable=False),
    Column("lat", Float),
    Column("lon", Float),
    Column("address", Text),
    Column("website", Text),
    Column("domain", String(255), index=True),
    Column("phone", String(100)),
    Column("maps_url", Text),
    Column("category", String(255)),
    Column("region", String(255)),
    Column("source", String(100)),
    Column("status", String(20), nullable=False, default="new", index=True),
    Column("note", Text),
    Column("career_status", String(20), nullable=False, default="unknown"),
    Column("career_url", Text),
    Column("career_info", Text),
    Column("career_checked_at", DateTime),
    Column("created_at", DateTime, default=now),
    Column("updated_at", DateTime, default=now, onupdate=now),
)

# Google'a giden her istek burada sayılır (gün anahtarı Pasifik saatine göre).
usage = Table(
    "usage", meta,
    Column("day", String(10), primary_key=True),
    Column("count", Integer, nullable=False, default=0),
)

scans = Table(
    "scans", meta,
    Column("id", Integer, primary_key=True),
    Column("query", String(255)),
    Column("bbox", String(255)),
    Column("requests", Integer),
    Column("found", Integer),
    Column("new", Integer),
    Column("created_at", DateTime, default=now),
)


def init_db() -> None:
    meta.create_all(engine)
