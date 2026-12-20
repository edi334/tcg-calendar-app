import { decode } from "turbo-stream";
import { config } from "../config.js";
import { haversineKm } from "../geo/distance.js";
import { forwardGeocode } from "../geo/nominatim.js";
import type { EventType, NormalizedEvent } from "./normalize.js";

// Asked for, not guaranteed: the server clamps this (to 100 originally, to 50
// as of Dec 2026), so paging below always uses the pageSize it reports back.
const REQUESTED_PAGE_SIZE = 100;

const KM_TO_MILES = 0.621371;

// Anything above this makes the server answer with a redirect to the same
// search at distance=100 instead of results (since around Nov 2026; before
// that, larger values were silently capped).
const MAX_DISTANCE_MILES = 100;

// Wizards' locator API takes miles; config.radiusKm is always km, so convert
// here at the call site rather than exposing two units in config.
function radiusMilesForWizards(): number {
  return Math.min(MAX_DISTANCE_MILES, Math.round(config.radiusKm * KM_TO_MILES));
}

const TARGET_TYPE_NAMES: Record<string, EventType> = {
  Prerelease: "prerelease",
  "Regional Championship Qualifier": "rcq",
  "Store Championship": "store_championship",
};

// Fallback slugs in case the taxonomy lookup below ever fails to resolve one of
// TARGET_TYPE_NAMES (e.g. Wizards renames a category) — keeps the sync alive
// with best-effort filtering instead of silently returning zero events.
const FALLBACK_TAG_TO_TYPE: Record<string, EventType> = {
  magic_prerelease: "prerelease",
  regional_championship_qualifier: "rcq",
  store_championship: "store_championship",
};

interface WizardsRawEvent {
  id: string;
  title: string;
  description?: string | null;
  scheduledStartTime: string;
  timeZone: string;
  tags: string[];
  entryFee: { amount: number; currency: string } | null;
  eventFormat: { id: string; name: string } | null;
  organization: {
    id: string;
    name: string;
    address: string;
    city: string;
    state: string;
    postalCode: string;
    website: string | null;
  };
  latitude: number | null;
  longitude: number | null;
  distance: number | null; // meters, from the search origin
}

interface EventTypeTaxonomyEntry {
  typeName: string;
  typeTag: { tag: string };
}

interface WizardsSearchData {
  taxonomy: { eventTypes: { eventTypes: EventTypeTaxonomyEntry[] } };
  events: {
    advancedSearchEvents: {
      events: WizardsRawEvent[];
      pageInfo: { page: number; pageSize: number; totalResults: number };
    };
  };
}

async function fetchPage(origin: string, page: number): Promise<WizardsSearchData> {
  const params = new URLSearchParams({
    query: origin,
    searchType: "magic-events",
    sortBy: "date",
    sortDirection: "Asc",
    distance: String(radiusMilesForWizards()),
    page: String(page),
    pageSize: String(REQUESTED_PAGE_SIZE),
  });
  const res = await fetch(`https://locator.wizards.com/search.data?${params}`);
  // 202 is how React Router encodes a redirect in a .data response — it means
  // the server rejected our search params, and there are no events in it.
  if (res.status !== 200 || !res.body) {
    throw new Error(`Wizards locator responded ${res.status} for origin "${origin}"`);
  }
  const { value, done } = await decode(res.body as unknown as ReadableStream<Uint8Array>);
  await done;

  const root = value as Record<string, { data: WizardsSearchData }>;
  const routeKey = Object.keys(root).find((k) => k.endsWith(").search"));
  if (!routeKey) {
    throw new Error("Wizards locator response shape changed: could not find search route data");
  }
  return root[routeKey].data;
}

// Fetches every page for one origin/waypoint.
async function fetchAllRawEventsForOrigin(
  origin: string
): Promise<{ raw: WizardsRawEvent[]; taxonomy: EventTypeTaxonomyEntry[] }> {
  const first = await fetchPage(origin, 1);
  const { totalResults, pageSize } = first.events.advancedSearchEvents.pageInfo;
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize));

  const raw = [...first.events.advancedSearchEvents.events];
  for (let page = 2; page <= totalPages; page++) {
    const data = await fetchPage(origin, page);
    raw.push(...data.events.advancedSearchEvents.events);
  }
  return { raw, taxonomy: first.taxonomy.eventTypes.eventTypes };
}

function resolveTagToType(taxonomy: EventTypeTaxonomyEntry[]): Map<string, EventType> {
  const tagToType = new Map<string, EventType>();
  for (const [typeName, eventType] of Object.entries(TARGET_TYPE_NAMES)) {
    const entry = taxonomy.find((t) => t.typeName === typeName);
    if (entry) tagToType.set(entry.typeTag.tag, eventType);
  }
  if (tagToType.size < Object.keys(TARGET_TYPE_NAMES).length) {
    console.warn(
      "[wizardsLocator] Taxonomy is missing one or more target event types; falling back to hardcoded tag slugs for the rest"
    );
    for (const [tag, eventType] of Object.entries(FALLBACK_TAG_TO_TYPE)) {
      if (![...tagToType.keys()].includes(tag)) tagToType.set(tag, eventType);
    }
  }
  return tagToType;
}

function normalize(
  ev: WizardsRawEvent,
  eventType: EventType,
  primaryOriginCoords: { lat: number; lng: number } | null
): NormalizedEvent {
  const org = ev.organization;
  // Recomputed from a single fixed origin rather than trusting the API's own
  // "distance" field, which is relative to whichever waypoint search found
  // this event — that'd otherwise show inconsistent distances for events
  // found via a secondary waypoint (see ORIGIN_QUERY's multi-waypoint note
  // in config.ts).
  const distanceKm =
    primaryOriginCoords && ev.latitude != null && ev.longitude != null
      ? haversineKm(primaryOriginCoords.lat, primaryOriginCoords.lng, ev.latitude, ev.longitude)
      : ev.distance != null
        ? ev.distance / 1000
        : null;
  return {
    id: `wizards-${ev.id}`,
    game: "mtg",
    eventType,
    title: ev.title,
    storeName: org?.name ?? "Unknown store",
    address: [org?.address, org?.city, org?.state, org?.postalCode].filter(Boolean).join(", "),
    // Filled in by syncEvents.ts via reverse geocoding — the raw API gives
    // no country field, only city/state/postalCode in inconsistent local
    // formats (see the multi-waypoint result sample checked during
    // development: state values ranged from ISO subdivision codes to plain
    // country names depending on the venue's country).
    country: null,
    lat: ev.latitude ?? null,
    lng: ev.longitude ?? null,
    startTime: ev.scheduledStartTime,
    timezone: ev.timeZone ?? null,
    distanceKm,
    priceAmount: ev.entryFee ? ev.entryFee.amount / 100 : null,
    priceCurrency: ev.entryFee?.currency ?? null,
    format: ev.eventFormat?.name ?? null,
    sourceUrl: `https://locator.wizards.com/search?searchType=magic-events&eventId=${ev.id}`,
  };
}

export async function fetchWizardsEvents(): Promise<NormalizedEvent[]> {
  const rawById = new Map<string, WizardsRawEvent>();
  let taxonomy: EventTypeTaxonomyEntry[] = [];

  for (const origin of config.originQueries) {
    const { raw, taxonomy: tax } = await fetchAllRawEventsForOrigin(origin);
    if (tax.length > 0) taxonomy = tax;
    for (const ev of raw) rawById.set(ev.id, ev);
  }

  const tagToType = resolveTagToType(taxonomy);
  const primaryOriginCoords = await forwardGeocode(config.originQuery).catch((err) => {
    console.error("[wizardsLocator] Failed to geocode primary origin, falling back to per-event API distance:", err);
    return null;
  });

  const normalized: NormalizedEvent[] = [];
  for (const ev of rawById.values()) {
    const matchedTag = ev.tags.find((t) => tagToType.has(t));
    if (!matchedTag) continue;
    normalized.push(normalize(ev, tagToType.get(matchedTag)!, primaryOriginCoords));
  }

  // A waypoint's own ~160km search radius can extend past radiusKm from the
  // primary origin (e.g. a waypoint placed near the edge of radiusKm) —
  // waypoints exist to reach the full radius despite the per-search cap,
  // not to extend coverage beyond it, so anything past the configured
  // radius gets dropped here regardless of which waypoint found it.
  return normalized.filter((ev) => ev.distanceKm == null || ev.distanceKm <= config.radiusKm);
}
