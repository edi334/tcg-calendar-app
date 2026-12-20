import { and, eq, gte, inArray, notInArray } from "drizzle-orm";
import { db } from "../db/client.js";
import { events } from "../db/schema.js";
import { notifyNewEvents } from "../notifications/notifyNewEvents.js";
import { fetchFabEvents } from "../sources/fabLocator.js";
import { fetchWizardsEvents } from "../sources/wizardsLocator.js";
import type { Game, NormalizedEvent } from "../sources/normalize.js";

export interface EventSource {
  name: string;
  // Every event this source returns has this game, and no other source
  // returns events of this game — pruning is scoped to it, so one source's
  // run can never delete another source's events.
  game: Game;
  fetch: () => Promise<NormalizedEvent[]>;
}

export const DEFAULT_SOURCES: EventSource[] = [
  { name: "wizards", game: "mtg", fetch: fetchWizardsEvents },
  { name: "fab", game: "fab", fetch: fetchFabEvents },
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
    const existingIds = new Set(
      (await db.select({ id: events.id }).from(events).where(inArray(events.id, seenIds))).map((r) => r.id)
    );
    newEvents = combined.filter((e) => !existingIds.has(e.id));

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
            eq(events.game, source.game),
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
