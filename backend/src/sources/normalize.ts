export type Game = "mtg" | "fab";

export type EventType =
  | "prerelease"
  | "rcq"
  | "store_championship"
  | "skirmish"
  | "pro_quest"
  | "battlegrounds"
  | "road_to_nationals"
  | "big_event";

// What kind of big event it is. Clients filter and label them all as one
// type ("big_event") and only use this to group the Big Events page.
export type BigEventType =
  | "regional_championship"
  | "spotlight_series"
  | "magiccon"
  | "pro_tour"
  | "world_championship"
  | "limited_championship"
  | "calling"
  | "world_premiere";

export interface NormalizedEvent {
  id: string;
  game: Game;
  eventType: EventType;
  title: string;
  storeName: string;
  address: string;
  country: string | null;
  lat: number | null;
  lng: number | null;
  startTime: string; // ISO 8601 UTC instant
  // Big events only (see bigEvent.ts)
  endDate?: string; // last day, YYYY-MM-DD
  bigEventType?: BigEventType;
  geocode?: { query: string; countryCodes?: string }; // resolved into lat/lng/country by the sync
  timezone: string | null; // IANA zone the venue is in, for local-time display
  distanceKm: number | null; // distance from the configured origin (ORIGIN_QUERY)
  priceAmount: number | null;
  priceCurrency: string | null;
  format: string | null;
  sourceUrl: string | null;
}
