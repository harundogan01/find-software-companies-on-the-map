/** Google Places API (New) - Text Search. Yalnızca sunucuda çalışır. */
import { reserveRequest } from "./usage";

const SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";

// websiteUri bu aramayı "Enterprise" seviyesine taşır: aylık 1.000 istek ücretsiz.
// Fotoğraf, yorum gibi ayrıca ücretlendirilen alanlar BİLEREK istenmiyor.
const FIELD_MASK = [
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
].join(",");

export interface Place {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  websiteUri?: string;
  nationalPhoneNumber?: string;
  googleMapsUri?: string;
  primaryTypeDisplayName?: { text: string };
  businessStatus?: string;
}

export interface SearchPage {
  places?: Place[];
  nextPageToken?: string;
}

export class PlacesError extends Error {}

/** bbox = [güney, batı, kuzey, doğu]. Her çağrı 1 istek sayılır. */
export async function searchPage(query: string, bbox: number[], pageToken?: string | null): Promise<SearchPage> {
  const key = process.env.GOOGLE_PLACES_API_KEY?.trim();
  const [south, west, north, east] = bbox;
  const body: Record<string, unknown> = {
    textQuery: query,
    languageCode: "tr",
    regionCode: "TR",
    pageSize: 20,
    locationRestriction: {
      rectangle: {
        low: { latitude: south, longitude: west },
        high: { latitude: north, longitude: east },
      },
    },
  };
  if (pageToken) body.pageToken = pageToken;

  await reserveRequest("google"); // sınır doluysa burada durur, Google'a istek gitmez

  const res = await fetch(SEARCH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-FieldMask": FIELD_MASK,
      ...(key ? { "X-Goog-Api-Key": key } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    let msg = await res.text();
    try {
      msg = JSON.parse(msg)?.error?.message ?? msg;
    } catch {
      /* düz metin */
    }
    if (/api key/i.test(msg)) {
      throw new PlacesError("Google API anahtarı eksik ya da geçersiz. Netlify'da GOOGLE_PLACES_API_KEY değerini kontrol et.");
    }
    throw new PlacesError(`Google hatası (${res.status}): ${msg.slice(0, 300)}`);
  }
  return (await res.json()) as SearchPage;
}
