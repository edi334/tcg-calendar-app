const NOMINATIM_BASE = "https://nominatim.openstreetmap.org";
// Nominatim's usage policy asks for max ~1 request/sec and a real
// identifying User-Agent — same constraints as the existing /api/geocode
// proxy, just called directly here (server-side, not user-triggered).
const USER_AGENT = "tcg-calendar-app/1.0 (personal project; event geocoding)";
const MIN_INTERVAL_MS = 1100;

let lastRequestAt = 0;

async function throttle(): Promise<void> {
  const wait = MIN_INTERVAL_MS - (Date.now() - lastRequestAt);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastRequestAt = Date.now();
}

export async function forwardGeocode(query: string): Promise<{ lat: number; lng: number } | null> {
  await throttle();
  const params = new URLSearchParams({ format: "json", limit: "1", q: query });
  const res = await fetch(`${NOMINATIM_BASE}/search?${params}`, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) return null;
  const results = (await res.json()) as Array<{ lat: string; lon: string }>;
  const first = results[0];
  if (!first) return null;
  return { lat: Number(first.lat), lng: Number(first.lon) };
}

// Returns an uppercase ISO 3166-1 alpha-2 code (e.g. "RO", "HU") to match
// the format FAB's own API already returns — not a display name, which
// Nominatim returns in the location's local language (e.g. "Magyarország"
// rather than "Hungary") and would create duplicate-looking entries in any
// country filter built from mixed sources.
export async function reverseGeocodeCountryCode(lat: number, lng: number): Promise<string | null> {
  await throttle();
  const params = new URLSearchParams({ format: "json", lat: String(lat), lon: String(lng), zoom: "3" });
  const res = await fetch(`${NOMINATIM_BASE}/reverse?${params}`, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) return null;
  const result = (await res.json()) as { address?: { country_code?: string } };
  const code = result.address?.country_code;
  return code ? code.toUpperCase() : null;
}
