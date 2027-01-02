// One way to write a date everywhere (Harel, 2026-12-25): "4 Dec", with the year only when it isn't
// this year's ("4 Dec 2025"), and "4 Dec, 14:05" with the time. In Israel time unless a zone is
// given, and spelled here rather than by the browser, so the server and every phone write the same.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const TEAM_ZONE = "Asia/Jerusalem";

const partsOf = (d: Date, zone: string | undefined) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone }).formatToParts(d).map((x) => [x.type, x.value]),
  );
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day), time: `${p.hour}:${p.minute}` };
};

// `zone`: undefined = the viewer's own (only in the browser, after hydration).
export function shortDay(at: Date | string, zone: string | undefined = TEAM_ZONE, now: Date = new Date()): string {
  const d = partsOf(new Date(at), zone);
  return `${d.day} ${MONTHS[d.month - 1]}${d.year === partsOf(now, zone).year ? "" : ` ${d.year}`}`;
}

// "29/12": a batch card's dates, as the shop writes them (Harel, 2027-01-02). The year and the hour are in
// what a press opens (`slashDayTime`: "29/12/2026, 14:05").
export function slashDay(at: Date | string, zone: string | undefined = TEAM_ZONE): string {
  const d = partsOf(new Date(at), zone);
  return `${d.day}/${d.month}`;
}
export function slashDayTime(at: Date | string, zone: string | undefined = TEAM_ZONE): string {
  const d = partsOf(new Date(at), zone);
  return `${d.day}/${d.month}/${d.year}, ${d.time}`;
}

export const dayAndTime = (at: Date | string, zone: string | undefined = TEAM_ZONE, now: Date = new Date()): string => `${shortDay(at, zone, now)}, ${partsOf(new Date(at), zone).time}`;

// "Mon 18 Jan 13:00": a saved integration's name (CAD page, Harel 2026-12-29).
export const weekDayTime = (at: Date | string, zone: string | undefined = TEAM_ZONE, now: Date = new Date()): string =>
  `${new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: zone }).format(new Date(at))} ${shortDay(at, zone, now)} ${partsOf(new Date(at), zone).time}`;
