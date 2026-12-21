import type { TcgEvent } from "../types";

// Big events span whole days and have no published hours: startTime is noon
// UTC on the first day, endDate is the last day.

export function startDay(event: TcgEvent): string {
  return event.startTime.slice(0, 10);
}

export function lastDay(event: TcgEvent): string {
  return event.endDate ?? startDay(event);
}

export function isOnDay(event: TcgEvent, day: string): boolean {
  return startDay(event) <= day && day <= lastDay(event);
}

/** Every day the event takes place, as YYYY-MM-DD. */
export function eventDays(event: TcgEvent): string[] {
  const days: string[] = [];
  const end = lastDay(event);
  const date = new Date(`${startDay(event)}T00:00:00Z`);
  for (let day = startDay(event); day <= end; day = date.toISOString().slice(0, 10)) {
    days.push(day);
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return days;
}

/** "Fri, Feb 26 – Sun, Feb 28, 2027", or a single date for a one-day event. */
export function formatDays(event: TcgEvent, style: "short" | "long" = "short"): string {
  const format = (day: string, year: boolean) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
      weekday: style,
      month: style,
      day: "numeric",
      year: year ? "numeric" : undefined,
      timeZone: "UTC",
    });
  const start = startDay(event);
  const end = lastDay(event);
  return start === end ? format(start, true) : `${format(start, false)} – ${format(end, true)}`;
}
