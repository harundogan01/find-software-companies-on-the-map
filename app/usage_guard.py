"""Google Places isteklerini sayar ve aylık ücretsiz kotayı aşmayı engeller."""
import datetime as dt
import os
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from .db import engine, usage

# Google'ın ücretsiz kotası aylık 1.000 istek (Text Search Enterprise).
# Güvenlik payı bırakarak 900'de duruyoruz.
MONTHLY_LIMIT = int(os.environ.get("MONTHLY_LIMIT", "900"))
DAILY_LIMIT = int(os.environ.get("DAILY_LIMIT", "60"))
_TZ = ZoneInfo("America/Los_Angeles")  # Google faturası Pasifik saatine göre gün/ay sayar


class LimitReached(Exception):
    pass


def _today() -> str:
    return dt.datetime.now(_TZ).strftime("%Y-%m-%d")


def stats() -> dict:
    today = _today()
    month = today[:7]
    with engine.connect() as c:
        day_count = c.execute(select(usage.c.count).where(usage.c.day == today)).scalar() or 0
        month_count = c.execute(
            select(func.coalesce(func.sum(usage.c.count), 0)).where(usage.c.day.like(month + "%"))
        ).scalar() or 0
    return {
        "today": int(day_count),
        "month": int(month_count),
        "dailyLimit": DAILY_LIMIT,
        "monthlyLimit": MONTHLY_LIMIT,
    }


def reserve() -> None:
    """İstek atmadan önce çağrılır; sınır doluysa LimitReached fırlatır."""
    s = stats()
    if s["month"] >= MONTHLY_LIMIT:
        raise LimitReached(
            f"Bu ayın güvenli sınırına ulaşıldı ({s['month']}/{MONTHLY_LIMIT}). "
            "Ücret çıkmaması için yeni ayın başına kadar tarama yapılamaz."
        )
    if s["today"] >= DAILY_LIMIT:
        raise LimitReached(f"Bugünün tarama sınırı doldu ({s['today']}/{DAILY_LIMIT}). Yarın devam edebilirsin.")
    today = _today()
    with engine.begin() as c:
        updated = c.execute(usage.update().where(usage.c.day == today).values(count=usage.c.count + 1)).rowcount
        if not updated:
            c.execute(usage.insert().values(day=today, count=1))
