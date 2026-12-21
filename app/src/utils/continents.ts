export type Continent = "Europe" | "North America" | "South America" | "Asia" | "Oceania" | "Africa";

export const CONTINENT_EMOJI: Record<Continent, string> = {
  Europe: "🏰",
  "North America": "🗽",
  "South America": "💃",
  Asia: "🏯",
  Oceania: "🦘",
  Africa: "🦁",
};

export const CONTINENT_ORDER = Object.keys(CONTINENT_EMOJI) as Continent[];

// ISO 3166-1 alpha-2. Central America and the Caribbean count as North
// America; Turkey, Cyprus, Russia and the Caucasus as Europe, matching how
// tournament organizers group them (EMEA).
const COUNTRIES: Record<Continent, string> = {
  Europe:
    "AD AL AM AT AX AZ BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GE GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM TR UA VA XK",
  "North America":
    "AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI",
  "South America": "AR BO BR CL CO EC FK GF GY PE PY SR UY VE",
  Asia: "AE AF BD BH BN BT CN HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TW UZ VN YE",
  Oceania: "AS AU CC CK CX FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS",
  Africa:
    "AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW",
};

const CONTINENT_BY_COUNTRY = new Map(
  CONTINENT_ORDER.flatMap((continent) => COUNTRIES[continent].split(" ").map((code) => [code, continent] as const))
);

export function continentOf(country: string | null): Continent | null {
  return country ? (CONTINENT_BY_COUNTRY.get(country.toUpperCase()) ?? null) : null;
}
