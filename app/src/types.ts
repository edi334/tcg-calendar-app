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

export type BigEventType =
  | "regional_championship"
  | "spotlight_series"
  | "magiccon"
  | "pro_tour"
  | "world_championship"
  | "limited_championship"
  | "calling"
  | "world_premiere";

export interface TcgEvent {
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
  // Big events only, null otherwise (see utils/eventDates.ts)
  endDate: string | null; // last day, YYYY-MM-DD
  bigEventType: BigEventType | null;
  timezone: string | null;
  distanceKm: number | null;
  priceAmount: number | null;
  priceCurrency: string | null;
  format: string | null;
  sourceUrl: string | null;
}

export interface SearchMeta {
  originQuery: string;
  radiusKm: number;
}

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  homeAddress: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Trip {
  id: string;
  userId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  events: TcgEvent[];
}

export const GAME_LABELS: Record<Game, string> = {
  mtg: "Magic: The Gathering",
  fab: "Flesh and Blood",
};

export const EVENT_TYPE_LABELS: Record<EventType, string> = {
  prerelease: "Prerelease",
  rcq: "Regional Championship Qualifier",
  store_championship: "Store Championship",
  skirmish: "Skirmish",
  pro_quest: "Pro Quest",
  battlegrounds: "Battlegrounds",
  road_to_nationals: "Road to Nationals",
  big_event: "Big Event",
};

// Sections of the Big Events page, in order. Everywhere else they're all
// just one type.
export const BIG_EVENT_GROUPS: Array<{ game: Game; type: BigEventType; label: string }> = [
  { game: "mtg", type: "world_championship", label: "Magic World Championship" },
  { game: "mtg", type: "pro_tour", label: "Magic Pro Tours" },
  { game: "mtg", type: "limited_championship", label: "Magic Limited Championship" },
  { game: "mtg", type: "magiccon", label: "MagicCons" },
  { game: "mtg", type: "spotlight_series", label: "Spotlight Series" },
  { game: "mtg", type: "regional_championship", label: "Regional Championships" },
  { game: "fab", type: "world_championship", label: "FAB World Championship" },
  { game: "fab", type: "pro_tour", label: "FAB Pro Tours" },
  { game: "fab", type: "calling", label: "Callings" },
  { game: "fab", type: "world_premiere", label: "World Premieres" },
];
