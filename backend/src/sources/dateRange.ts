export interface DateRange {
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD, same as start for a one-day event
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const RANGE =
  /\b([A-Z][a-z]{2,8})\.? (\d{1,2})(?:, (\d{4}))?(?: ?- ?(?:([A-Z][a-z]{2,8})\.? )?(\d{1,2})(?:, (\d{4}))?)?/;

// No real event lasts longer; anything above this is a misread.
const MAX_DAYS = 10;

/**
 * Finds the first date range written the way Wizards and LSS do: "January
 * 9–10, 2027", "Feb 27 - Mar 1, 2026", "February 14, 2027". When the year is
 * left out ("October 9–11"), it's the first one at or after `notBefore`.
 */
export function parseDateRange(text: string, notBefore?: Date): DateRange | null {
  const match = RANGE.exec(text.replace(/[–—]/g, "-").replace(/\s+/g, " "));
  if (!match) return null;
  const [, startMonthName, startDay, firstYear, endMonthName, endDay, lastYear] = match;

  const startMonth = MONTHS.indexOf(startMonthName.slice(0, 3).toLowerCase());
  const endMonth = endMonthName ? MONTHS.indexOf(endMonthName.slice(0, 3).toLowerCase()) : startMonth;
  if (startMonth < 0 || endMonth < 0) return null;

  let endYear = Number(lastYear ?? firstYear);
  if (Number.isNaN(endYear)) {
    if (!notBefore) return null;
    endYear = notBefore.getUTCFullYear() + (endMonth < notBefore.getUTCMonth() ? 1 : 0);
  }
  const startYear = startMonth > endMonth ? endYear - 1 : endYear;

  const start = Date.UTC(startYear, startMonth, Number(startDay));
  const end = Date.UTC(endYear, endMonth, Number(endDay ?? startDay));
  if (end < start || end - start > MAX_DAYS * 86_400_000) return null;
  return { start: toDateKey(start), end: toDateKey(end) };
}

function toDateKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
