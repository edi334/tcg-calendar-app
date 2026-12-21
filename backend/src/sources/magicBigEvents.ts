import * as cheerio from "cheerio";
import { bigEvent } from "./bigEvent.js";
import { parseDateRange } from "./dateRange.js";
import type { NormalizedEvent } from "./normalize.js";

// There's no API for these. Everything comes from pages Wizards publishes
// itself, matched on their wording rather than on CSS classes, because
// magic.gg's class names are generated and change with every release.
const SPOTLIGHT_URL = "https://magic.gg/spotlight";
const EVENTS_URL = "https://magic.gg/events";
const NEWS_URL = "https://magic.gg/news";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

async function fetchHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, "Accept-Language": "en" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`${url} responded ${res.status}`);
  return res.text();
}

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

// "Lille, France: January 9–10, 2027", next to a title like "Magic Spotlight:
// Star Trek — Limited Format" and a link to the organizer.
export function parseSpotlight(html: string): NormalizedEvent[] {
  const $ = cheerio.load(html);
  const found: NormalizedEvent[] = [];
  $("div").each((_, el) => {
    if ($(el).children().length > 0) return;
    const match = /^(.+?): (.+)$/.exec(clean($(el).text()));
    const dates = match && parseDateRange(match[2]);
    if (!match || !dates) return;
    const card = $(el).parent();
    const [name, format] = clean(card.children().first().text()).split(" — ");
    if (!name.startsWith("Magic Spotlight")) return;
    const location = match[1];
    const city = location.split(",")[0];
    found.push(
      bigEvent({
        game: "mtg",
        bigEventType: "spotlight_series",
        key: `spotlight-${dates.start.slice(0, 4)}-${city}`,
        title: `${name} – ${city}`,
        dates,
        location,
        format: format?.replace(/ Format$/, ""),
        sourceUrl: card.find("a[href^='http']").attr("href") ?? SPOTLIGHT_URL,
      })
    );
  });
  return found;
}

export async function fetchSpotlightSeries(): Promise<NormalizedEvent[]> {
  return parseSpotlight(await fetchHtml(SPOTLIGHT_URL));
}

// The yearly announcement lists "MagicCon: Detroit: February 26–28, 2027",
// then each tournament as "Pro Tour Nauctis at MagicCon: Detroit" with its
// format and dates nested below. The Limited Championship isn't at a MagicCon
// and only gets a sentence: "the 2027 Magic Limited Championship will take
// place on June 18–20, 2027, in Minneapolis, Minnesota."
export function parseMagicConArticle(html: string, url: string): NormalizedEvent[] {
  const $ = cheerio.load(html);
  const found: NormalizedEvent[] = [];
  $("li").each((_, el) => {
    const details = $(el)
      .find("li")
      .toArray()
      .map((li) => clean($(li).text()));
    const heading = clean($(el).clone().children("ul").remove().end().text());

    const convention = /^MagicCon: (.+?): (.+)$/.exec(heading);
    const conventionDates = convention && parseDateRange(convention[2]);
    if (convention && conventionDates) {
      const city = convention[1];
      found.push(
        bigEvent({
          game: "mtg",
          bigEventType: "magiccon",
          key: `magiccon-${conventionDates.start.slice(0, 4)}-${city}`,
          title: `MagicCon: ${city}`,
          dates: conventionDates,
          location: city,
          sourceUrl: url,
        })
      );
      return;
    }

    const tournament = /^(?:The )?(.*(Pro Tour|World Championship).*) at MagicCon: (.+)$/i.exec(heading);
    const dates = details.map((d) => parseDateRange(d)).find((d) => d != null);
    if (!tournament || !dates) return;
    const [, name, kind, city] = tournament;
    const isWorlds = kind.toLowerCase() === "world championship";
    found.push(
      bigEvent({
        game: "mtg",
        bigEventType: isWorlds ? "world_championship" : "pro_tour",
        // Not the name: "second Pro Tour of 2027" gets a real one later on.
        key: `${isWorlds ? "worlds" : "pro-tour"}-${dates.start.slice(0, 4)}-${city}`,
        title: name[0].toUpperCase() + name.slice(1),
        dates,
        venue: `MagicCon: ${city}`,
        location: city,
        format: details.find((d) => !parseDateRange(d)),
        sourceUrl: url,
      })
    );
  });

  $("p").each((_, el) => {
    const match = /Magic Limited Championship will take place on (.+? \d{4}), in ([^.]+)\./.exec(clean($(el).text()));
    const dates = match && parseDateRange(match[1]);
    if (!match || !dates) return;
    found.push(
      bigEvent({
        game: "mtg",
        bigEventType: "limited_championship",
        key: `limited-championship-${dates.start.slice(0, 4)}`,
        title: "Magic Limited Championship",
        dates,
        location: match[2],
        format: "Limited",
        sourceUrl: url,
      })
    );
  });
  return found;
}

export async function fetchMagicConsAndProTours(): Promise<NormalizedEvent[]> {
  // The announcement's address changes every year, but the site's own menu
  // always links to it.
  const $ = cheerio.load(await fetchHtml(EVENTS_URL));
  const urls = new Set<string>();
  $("a[href^='http']").each((_, el) => {
    if (/^MagicCons in \d{4}$/.test(clean($(el).text()))) urls.add($(el).attr("href")!);
  });
  if (urls.size === 0) throw new Error(`No "MagicCons in <year>" link on ${EVENTS_URL}`);
  const pages = await Promise.all([...urls].map(async (url) => parseMagicConArticle(await fetchHtml(url), url)));
  return pages.flat();
}

// Narrows down city names the article gives without a country ("Melbourne").
const REGION_COUNTRY_CODES: Record<string, string> = {
  Japan: "jp",
  "United States": "us",
  Canada: "ca",
  "Australia/New Zealand": "au,nz",
  China: "cn",
  "Chinese Taipei": "tw",
};

// Under a "Regional Championships for the ..." heading: a list of "EMEA—hosted
// by Fanfinity", each with "February 12–14, 2027, in Bilbao Spain" nested below.
export function parseRegionalChampionshipArticle(html: string, url: string): NormalizedEvent[] {
  const $ = cheerio.load(html);
  const published = /\b[A-Z][a-z]+ \d{1,2}, \d{4}\b/.exec(clean($("body").text()))?.[0];
  const notBefore = published ? new Date(`${published} UTC`) : undefined;

  const found: NormalizedEvent[] = [];
  $("h2").each((_, heading) => {
    if (!/^Regional Championships for/i.test(clean($(heading).text()))) return;
    const section = $(heading).nextUntil("h2");
    const format = /\b(Standard|Modern|Pioneer|Legacy|Limited)\b/.exec(section.filter("p").text())?.[1];

    section.filter("ul").children("li").each((_, regionEl) => {
      const regionText = clean($(regionEl).clone().children("ul").remove().end().text());
      const [region, host] = regionText.split(/\s*—\s*hosted by\s*/i);
      const hostUrl = $(regionEl).children("a[href^='http']").attr("href");

      $(regionEl).find("li").each((_, eventEl) => {
        const text = clean($(eventEl).text());
        const dates = parseDateRange(text, notBefore);
        const location = / in (.+)$/.exec(text)?.[1];
        if (!dates || !location) return; // "TBA"
        const city = location.split(",")[0];
        found.push(
          bigEvent({
            game: "mtg",
            bigEventType: "regional_championship",
            // With the month: a city can host two rounds in one year.
            key: `rc-${dates.start.slice(0, 7)}-${city}`,
            title: `Regional Championship ${region} – ${city}`,
            dates,
            venue: host && `Hosted by ${host}`,
            location,
            countryCodes: REGION_COUNTRY_CODES[region],
            format,
            sourceUrl: hostUrl ?? url,
          })
        );
      });
    });
  });
  return found;
}

export async function fetchRegionalChampionships(): Promise<NormalizedEvent[]> {
  // Addresses also sit in the page's embedded data, with escaped slashes.
  const news = (await fetchHtml(NEWS_URL)).replace(/\\u002F/g, "/");
  const slugs = new Set([...news.matchAll(/\/news\/([\w-]*regional-championship[\w-]*)/g)].map((m) => m[1]));
  if (slugs.size === 0) throw new Error(`No Regional Championship articles on ${NEWS_URL}`);
  const byId = new Map<string, NormalizedEvent>();
  // Oldest first, so what a newer article says about an event wins.
  for (const slug of [...slugs].sort()) {
    const url = `${NEWS_URL}/${slug}`;
    for (const ev of parseRegionalChampionshipArticle(await fetchHtml(url), url)) byId.set(ev.id, ev);
  }
  return [...byId.values()];
}
