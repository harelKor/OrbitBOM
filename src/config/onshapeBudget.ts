// The team's Onshape API allowance (2026-11-03). Onshape's Enterprise plan gives the team's OAuth
// app 25,000 calls a year (Harel, 2026-12-24), shared by every member, and answers 402 once
// they're gone: then Update BOM, previews and exports stop for everyone. The app counts every call
// and stops itself before that. Edit here.

// Onshape's yearly allowance and the day it renews each year (month-day of the subscription's
// renewal date): the year's count starts again from that day. Read on Onshape's own page on
// 2027-01-01: day 148 of 365 of the billing year, so about 6 August. The right date only needs
// changing here, everything below follows it.
export const YEARLY_CALLS = 25_000;
export const RENEWS_ON = "08-06";
// Calls Onshape's dashboard showed when the app started counting team-wide (2026-11-03): the
// allowance year that day falls in starts from here; later years start from 0.
export const COUNTING_STARTED = "2026-11-03";
export const CALLS_BEFORE_COUNTING = 300;

// The first day (YYYY-MM-DD) of the allowance year `day` is in: the latest RENEWS_ON on or before it.
export function allowanceYearStart(day: string): string {
  const year = Number(day.slice(0, 4));
  const thisYear = `${year}-${RENEWS_ON}`;
  return thisYear <= day ? thisYear : `${year - 1}-${RENEWS_ON}`;
}

// The first day of the next allowance year after `day` (YYYY-MM-DD).
export function nextRenewal(day: string): string {
  const start = allowanceYearStart(day);
  return `${Number(start.slice(0, 4)) + 1}-${RENEWS_ON}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const nextDay = (day: string) => new Date(Date.parse(day) + DAY_MS).toISOString().slice(0, 10);
// Days from `day` (counted) to the next renewal (not counted): at least 1.
export function daysLeftInYear(day: string): number {
  return Math.max(1, Math.round((Date.parse(nextRenewal(day)) - Date.parse(day)) / DAY_MS));
}

// Pacing the year by the FRC season (Harel, 2026-12-24; it was the same share every day, which
// choked January's CAD weeks). Each day weighs as much as the season needs it (from / to are
// month-day, both counted); a day in none of these weighs OFF_SEASON_WEIGHT.
export const SEASON = [
  { from: "01-01", to: "01-08", weight: 1 }, // before kickoff
  { from: "01-09", to: "01-15", weight: 10 }, // kickoff
  { from: "01-16", to: "01-23", weight: 28 }, // CAD week: about 890 a day (Harel, 2026-12-25)
  { from: "01-24", to: "01-31", weight: 10 },
  { from: "02-01", to: "02-29", weight: 4 }, // building
  { from: "03-01", to: "04-25", weight: 2 }, // competitions
] as const;
export const OFF_SEASON_WEIGHT = 0.4;

export function dayWeight(day: string): number {
  const md = day.slice(5);
  return SEASON.find((s) => s.from <= md && md <= s.to)?.weight ?? OFF_SEASON_WEIGHT;
}

// The weights of the days left in the allowance year, `day` included.
export function weightLeftInYear(day: string): number {
  const end = nextRenewal(day);
  let sum = 0;
  for (let d = day; d < end; d = nextDay(d)) sum += dayWeight(d);
  return sum;
}

// The year's last calls, kept so the competition months can't be starved: only priority calls
// (Update BOM, Update CAD and their commits) use them, and only from PROTECTED_FROM on.
export const PROTECTED_CALLS = 2_000;
export const PROTECTED_FROM = "03-01";

// Whether `day` is on or after the allowance year's first PROTECTED_FROM.
export function protectedOpen(day: string): boolean {
  const start = allowanceYearStart(day);
  const opens = `${start.slice(0, 4)}-${PROTECTED_FROM}`;
  return day >= (opens >= start ? opens : `${Number(start.slice(0, 4)) + 1}-${PROTECTED_FROM}`);
}

// The least a day gets, so the app stays usable off season and when the year runs low. It isn't
// added to the day's share, and never goes past what's left of the year.
export const PACE_FLOOR_CALLS = 20;
// The most a day gets, however many quiet days came before it, and how far Update BOM / CAD may go
// on any day: three times the busiest day so far (458, 21 Dec 2026), so something calling Onshape in
// a loop can't eat the year in one evening.
export const MOST_A_DAY = 1_500;

// The team's cap for a day, from the calls the allowance year had used before it (so it doesn't
// shrink as the day goes on): the day's share, by weight, of what's left before the protected
// calls. Calls a quiet day didn't use go to the days after it.
export function pacedDailyCap(usedBeforeToday: number, day: string): number {
  const left = Math.max(0, YEARLY_CALLS - PROTECTED_CALLS - usedBeforeToday);
  // The weights are fractions, so a whole share can come out a hair under itself.
  const share = Math.floor((left * dayWeight(day)) / weightLeftInYear(day) + 1e-6);
  return Math.min(left, MOST_A_DAY, Math.max(PACE_FLOOR_CALLS, share));
}

// How a call counts against the day and the year: automatic work (part thumbnails after a sync, 3D
// previews re-made when opened) stops first, at BACKGROUND_SHARE of the day's cap; a member's own
// work stops at the cap; Update BOM / Update CAD (their commits, part data and 3D too), which the BOM
// depends on, go on to MOST_A_DAY (Harel, 2026-12-25). `extra`: what admins added for the day on
// Profile, ALLOW_MORE_CALLS a press; the days after it get that much less. A member has no smaller limit of their own (Harel, 2026-12-24): one CAD
// lead does most updates.
export type CallPriority = "background" | "normal" | "priority";
export const BACKGROUND_SHARE = 0.6;
export const ALLOW_MORE_CALLS = 300;

export function dayLimit(cap: number, priority: CallPriority, extra = 0): number {
  if (priority === "background") return Math.floor(cap * BACKGROUND_SHARE);
  return priority === "priority" ? Math.max(MOST_A_DAY, cap + extra) : cap + extra;
}

// From this share of the year's allowance, automatic work stops for the rest of the year.
export const YEAR_BACKGROUND_STOP = 0.9;

// The year's count at which such a call is refused.
export function yearLimit(priority: CallPriority, day: string): number {
  const shared = YEARLY_CALLS - PROTECTED_CALLS;
  if (priority === "background") return Math.min(shared, YEARLY_CALLS * YEAR_BACKGROUND_STOP);
  return priority === "priority" && protectedOpen(day) ? YEARLY_CALLS : shared;
}
