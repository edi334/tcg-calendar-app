import * as cheerio from "cheerio";
import { bigEvent } from "./bigEvent.js";
import { parseDateRange } from "./dateRange.js";
import { fetchFab } from "./fabLocator.js";
import type { BigEventType, NormalizedEvent } from "./normalize.js";

const WORLD_TOUR_URL = "https://fabtcg.com/organised-play/";

// World Premieres are on the same page but aren't tracked.
const TITLE_TYPES: Array<{ pattern: RegExp; type: BigEventType }> = [
  { pattern: /world championship/i, type: "world_championship" },
  { pattern: /pro tour/i, type: "pro_tour" },
  { pattern: /calling/i, type: "calling" },
];

// Each event is a card: "Calling: Toulouse" over "Apr 2-4, 2027 / MEETT
// Toulouse / Registration open now!". The venue is missing until it's known.
export function parseWorldTour(html: string): NormalizedEvent[] {
  const $ = cheerio.load(html);
  const found: NormalizedEvent[] = [];
  $("h3").each((_, el) => {
    const title = $(el).text().replace(/\s+/g, " ").trim();
    const type = TITLE_TYPES.find(({ pattern }) => pattern.test(title))?.type;
    const [when, ...rest] = $(el).next("p").text().split(" / ").map((s) => s.trim());
    const dates = type && when && parseDateRange(when);
    if (!type || !dates) return;
    const city = title.split(": ").pop()!;
    found.push(
      bigEvent({
        game: "fab",
        bigEventType: type,
        key: `${dates.start.slice(0, 4)}-${title}`,
        title,
        dates,
        venue: rest.find((s) => !/^registration/i.test(s)),
        location: city,
        sourceUrl: $(el).closest("a[href^='http']").attr("href") ?? WORLD_TOUR_URL,
      })
    );
  });
  return found;
}

export async function fetchFabWorldTour(): Promise<NormalizedEvent[]> {
  return parseWorldTour(await (await fetchFab(WORLD_TOUR_URL)).text());
}
