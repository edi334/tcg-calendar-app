import type { DateRange } from "./dateRange.js";
import type { BigEventType, Game, NormalizedEvent } from "./normalize.js";

export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

interface BigEventInput {
  game: Game;
  bigEventType: BigEventType;
  /** Identifies the event across syncs, so it must survive a changed date or venue. */
  key: string;
  title: string;
  dates: DateRange;
  /** Venue or organizer, when known. */
  venue?: string;
  location: string;
  countryCodes?: string;
  format?: string | null;
  sourceUrl: string;
}

export function bigEvent(input: BigEventInput): NormalizedEvent {
  return {
    id: `${input.game}-big-${slugify(input.key)}`,
    game: input.game,
    eventType: "big_event",
    bigEventType: input.bigEventType,
    title: input.title,
    storeName: input.venue ?? "",
    address: input.location,
    country: null,
    lat: null,
    lng: null,
    geocode: { query: input.location, countryCodes: input.countryCodes },
    // Only the days are published, not the hours. Noon UTC keeps the UTC date
    // equal to the day it starts; clients show dates only for these.
    startTime: `${input.dates.start}T12:00:00.000Z`,
    endDate: input.dates.end,
    timezone: null,
    distanceKm: null,
    priceAmount: null,
    priceCurrency: null,
    format: input.format ?? null,
    sourceUrl: input.sourceUrl,
  };
}
