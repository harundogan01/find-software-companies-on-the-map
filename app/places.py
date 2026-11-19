"""Google Places API (New) - Text Search."""
import os

import httpx

from .usage_guard import reserve

SEARCH_URL = "https://places.googleapis.com/v1/places:searchText"
# websiteUri bu aramayı "Enterprise" seviyesine taşır: aylık 1.000 istek ücretsiz.
# Fotoğraf, yorum vb. alanlar BİLEREK istenmiyor (ayrı ücretlendirilirler).
FIELD_MASK = ",".join([
    "places.id",
    "places.displayName",
    "places.formattedAddress",
    "places.location",
    "places.websiteUri",
    "places.nationalPhoneNumber",
    "places.googleMapsUri",
    "places.primaryTypeDisplayName",
    "places.businessStatus",
    "nextPageToken",
])


class PlacesError(Exception):
    pass


def _api_key() -> str:
    key = os.environ.get("GOOGLE_PLACES_API_KEY", "").strip()
    if not key:
        raise PlacesError("GOOGLE_PLACES_API_KEY ayarlanmamış.")
    return key


async def search_page(client: httpx.AsyncClient, query: str, bbox: list[float], page_token: str | None = None) -> dict:
    """bbox = [güney, batı, kuzey, doğu]. Her çağrı 1 istek sayılır."""
    south, west, north, east = bbox
    body = {
        "textQuery": query,
        "languageCode": "tr",
        "regionCode": "TR",
        "pageSize": 20,
        "locationRestriction": {
            "rectangle": {
                "low": {"latitude": south, "longitude": west},
                "high": {"latitude": north, "longitude": east},
            }
        },
    }
    if page_token:
        body["pageToken"] = page_token
    reserve()  # sınır doluysa burada durur, Google'a istek gitmez
    r = await client.post(
        SEARCH_URL,
        json=body,
        headers={"X-Goog-Api-Key": _api_key(), "X-Goog-FieldMask": FIELD_MASK},
        timeout=30,
    )
    if r.status_code != 200:
        try:
            msg = r.json().get("error", {}).get("message", r.text[:300])
        except ValueError:
            msg = r.text[:300]
        raise PlacesError(f"Google hatası ({r.status_code}): {msg}")
    return r.json()
