import { and, eq, gte, inArray, isNotNull, lt, ne, notInArray } from "drizzle-orm";
import { db } from "../db/client.js";
import { events } from "../db/schema.js";
import { config } from "../config.js";
import { haversineKm } from "../geo/distance.js";
import { forwardGeocode, reverseGeocodeCountryCode, type GeocodedPlace } from "../geo/nominatim.js";
import { notifyNewEvents } from "../notifications/notifyNewEvents.js";
import { fetchFabWorldTour } from "../sources/fabBigEvents.js";
import { fetchFabEvents } from "../sources/fabLocator.js";
import { fetchMagicConsAndProTours, fetchRegionalChampionships, fetchSpotlightSeries } from "../sources/magicBigEvents.js";
import { fetchWizardsEvents } from "../sources/wizardsLocator.js";
import type { BigEventType, Game, NormalizedEvent } from "../sources/normalize.js";

export interface EventSource {
  name: string;
  // Every event this source returns has this game and, for big events, one of
  // these types; no other source returns that combination. Pruning is scoped
  // to it, so one source's run can never delete another source's events.
  game: Game;
  bigEventTypes?: BigEventType[];
  fetch: () => Promise<NormalizedEvent[]>;
}

export const DEFAULT_SOURCES: EventSource[] = [
  { name: "wizards", game: "mtg", fetch: fetchWizardsEvents },
  { name: "fab", game: "fab", fetch: fetchFabEvents },
  { name: "mtg-spotlight", game: "mtg", bigEventTypes: ["spotlight_series"], fetch: fetchSpotlightSeries },
  {
    name: "mtg-magiccon",
    game: "mtg",
    bigEventTypes: ["magiccon", "pro_tour", "world_championship", "limited_championship"],
    fetch: fetchMagicConsAndProTours,
  },
  { name: "mtg-regional", game: "mtg", bigEventTypes: ["regional_championship"], fetch: fetchRegionalChampionships },
  {
    name: "fab-world-tour",
    game: "fab",
    bigEventTypes: ["calling", "pro_tour", "world_championship", "world_premiere"],
    fetch: fetchFabWorldTour,
  },
];

export interface SourceSyncResult {
  // "failed" (fetch threw) and "empty" (zero events) both leave that
  // source's existing events untouched instead of pruning them.
  status: "ok" | "failed" | "empty";
  fetched: number;
  pruned: number;
}

export interface SyncResult {
  sources: Record<string, SourceSyncResult>;
  upserted: number;
  pruned: number;
}

function venueKey(lat: number, lng: number): string {
  return `${lat},${lng}`;
}

// Which stored events a source is responsible for, and so may prune.
function ownedBy(source: EventSource, sourceEvents: NormalizedEvent[]) {
  const sameGame = eq(events.game, source.game);
  if (!source.bigEventTypes) return and(sameGame, ne(events.eventType, "big_event"));
  // Big events are announced by the year. When a page moves on to the next
  // one, whatever is left of the current year is still happening.
  const years = sourceEvents.map((e) => new Date(e.startTime).getUTCFullYear());
  return and(
    sameGame,
    eq(events.eventType, "big_event"),
    inArray(events.bigEventType, source.bigEventTypes),
    gte(events.startTime, new Date(Date.UTC(Math.min(...years), 0, 1))),
    lt(events.startTime, new Date(Date.UTC(Math.max(...years) + 1, 0, 1)))
  );
}

// Big events only come with a place name. Looks each one up once, then reuses
// the stored result for as long as the name stays the same.
async function locateBigEvents(bigEvents: NormalizedEvent[]): Promise<void> {
  if (bigEvents.length === 0) return;
  const known = await db
    .select({ id: events.id, address: events.address, lat: events.lat, lng: events.lng, country: events.country })
    .from(events)
    .where(inArray(events.id, bigEvents.map((e) => e.id)));
  const knownById = new Map(known.map((r) => [r.id, r]));
  const origin = await forwardGeocode(config.originQuery).catch(() => null);
  const lookups = new Map<string, GeocodedPlace | null>();

  for (const ev of bigEvents) {
    if (!ev.geocode) continue;
    const { query, countryCodes } = ev.geocode;
    const stored = knownById.get(ev.id);
    let place: Pick<NormalizedEvent, "lat" | "lng" | "country"> | null = null;
    if (stored?.address === ev.address && stored.lat != null && stored.country != null) {
      place = stored;
    } else {
      const key = `${query}|${countryCodes ?? ""}`;
      try {
        if (!lookups.has(key)) lookups.set(key, await forwardGeocode(query, countryCodes));
        place = lookups.get(key) ?? null;
      } catch (err) {
        console.error(`[sync] Geocode failed for ${ev.id}:`, err);
      }
      if (!place) console.warn(`[sync] Couldn't locate "${query}" (${ev.id}); retrying next run`);
    }
    if (!place) continue;
    ev.lat = place.lat;
    ev.lng = place.lng;
    ev.country = place.country;
    if (origin && ev.lat != null && ev.lng != null) {
      ev.distanceKm = haversineKm(origin.lat, origin.lng, ev.lat, ev.lng);
    }
  }
}

function toRow(ev: NormalizedEvent, syncedAt: Date) {
  return {
    id: ev.id,
    game: ev.game,
    eventType: ev.eventType,
    title: ev.title,
    storeName: ev.storeName,
    address: ev.address,
    country: ev.country,
    lat: ev.lat,
    lng: ev.lng,
    startTime: new Date(ev.startTime),
    endDate: ev.endDate ?? null,
    bigEventType: ev.bigEventType ?? null,
    timezone: ev.timezone,
    distanceKm: ev.distanceKm,
    priceAmount: ev.priceAmount,
    priceCurrency: ev.priceCurrency,
    format: ev.format,
    sourceUrl: ev.sourceUrl,
    lastSyncedAt: syncedAt,
  };
}

export async function syncEvents(sources: EventSource[] = DEFAULT_SOURCES): Promise<SyncResult> {
  const startedAt = new Date();

  const settled = await Promise.allSettled(sources.map((s) => s.fetch()));

  const fetched = sources.map((source, i) => {
    const outcome = settled[i];
    if (outcome.status === "rejected") {
      console.error(`[sync] ${source.name} fetch failed; keeping its existing events:`, outcome.reason);
      return { source, events: [] as NormalizedEvent[], status: "failed" as const };
    }
    if (outcome.value.length === 0) {
      // Never happens legitimately for this search area — far more likely
      // an upstream change or outage than every event being cancelled.
      console.warn(`[sync] ${source.name} returned zero events; keeping its existing events`);
      return { source, events: [] as NormalizedEvent[], status: "empty" as const };
    }
    return { source, events: outcome.value, status: "ok" as const };
  });

  const combined = fetched.flatMap((f) => f.events);

  let newEvents: NormalizedEvent[] = [];
  if (combined.length > 0) {
    const seenIds = combined.map((e) => e.id);
    const existingRows = await db
      .select({ id: events.id })
      .from(events)
      .where(inArray(events.id, seenIds));
    const existingIds = new Set(existingRows.map((r) => r.id));
    newEvents = combined.filter((e) => !existingIds.has(e.id));

    await locateBigEvents(combined.filter((e) => e.eventType === "big_event"));

    // Wizards' raw API gives no country field (see wizardsLocator.ts), so
    // those events arrive with country=null. Reuse whatever we already
    // learned for that venue (this run or a previous one, from any event
    // held there) so only genuinely new/unresolved venues hit Nominatim.
    const venueRows = await db
      .selectDistinct({ lat: events.lat, lng: events.lng, country: events.country })
      .from(events)
      .where(and(isNotNull(events.country), isNotNull(events.lat), isNotNull(events.lng)));
    const countryByVenue = new Map(venueRows.map((r) => [venueKey(r.lat!, r.lng!), r.country]));
    for (const ev of combined) {
      if (ev.country != null || ev.lat == null || ev.lng == null) continue;
      const key = venueKey(ev.lat, ev.lng);
      const cached = countryByVenue.get(key);
      if (cached) {
        ev.country = cached;
        continue;
      }
      try {
        ev.country = await reverseGeocodeCountryCode(ev.lat, ev.lng);
        if (ev.country) countryByVenue.set(key, ev.country);
      } catch (err) {
        console.error(`[sync] Reverse geocode failed for ${ev.id}:`, err);
      }
    }

    for (const ev of combined) {
      const row = toRow(ev, startedAt);
      await db.insert(events).values(row).onConflictDoUpdate({ target: events.id, set: row });
    }
  }

  // Remove future events that vanished from their source (e.g. cancelled) —
  // but only for sources that came back healthy this run. A failed or empty
  // source keeps its events: deleting them would also cascade them out of
  // users' trips, and re-adding them next run would re-notify everyone.
  // Past events are never touched.
  const results: Record<string, SourceSyncResult> = {};
  let prunedTotal = 0;
  for (const { source, events: sourceEvents, status } of fetched) {
    let pruned = 0;
    if (status === "ok") {
      const deleted = await db
        .delete(events)
        .where(
          and(
            ownedBy(source, sourceEvents),
            gte(events.startTime, startedAt),
            notInArray(
              events.id,
              sourceEvents.map((e) => e.id)
            )
          )
        )
        .returning({ id: events.id });
      pruned = deleted.length;
    }
    results[source.name] = { status, fetched: sourceEvents.length, pruned };
    prunedTotal += pruned;
  }

  if (newEvents.length > 0) {
    try {
      await notifyNewEvents(newEvents);
    } catch (err) {
      console.error("[sync] Failed to send new-event notifications:", err);
    }
  }

  return { sources: results, upserted: combined.length, pruned: prunedTotal };
}
