// The team's Onshape API allowance (2026-11-03). Onshape's Enterprise plan gives the team's OAuth
// app 10,000 calls a year, shared by every member, and answers 402 once they're gone: then
// Update BOM, previews and exports stop for everyone. The app counts every call and stops
// itself well before that. Edit here.

// Onshape's yearly allowance and the day it renews each year (month-day of the subscription's
// renewal date): the year's count starts again from that day.
export const YEARLY_CALLS = 10_000;
export const RENEWS_ON = "01-01";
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

// A day's calls for the whole team. Automatic work (part thumbnails after a sync, 3D previews
// re-made when opened) stops at BACKGROUND_SHARE of it, so Update BOM, Commit and exports
// a member asks for still work on a busy day.
export const TEAM_DAILY_CALLS = 500;
export const BACKGROUND_SHARE = 0.6;

// Pacing the year (season readiness, 2026-12-16): at 500 a day, twenty busy days would use the
// whole year. So each day's cap is what's left of the year spread over the days left in it
// (counted from the start of the day, so it doesn't shrink as the day goes on), never more than
// TEAM_DAILY_CALLS and never less than PACE_FLOOR_CALLS, so a quiet day saves calls for a busy
// one and the app stays usable even when the year runs low. On top of that day's cap, RESERVE_CALLS
// are kept for what a member asks for that the BOM depends on (Update BOM, Update CAD and their
// commits): ordinary calls stop at the cap, those go on into the reserve.
export const PACE_FLOOR_CALLS = 100;
export const RESERVE_CALLS = 100;

// The first day of the next allowance year after `day` (YYYY-MM-DD).
export function nextRenewal(day: string): string {
  const start = allowanceYearStart(day);
  return `${Number(start.slice(0, 4)) + 1}-${RENEWS_ON}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
// Days from `day` (counted) to the next renewal (not counted): at least 1.
export function daysLeftInYear(day: string): number {
  return Math.max(1, Math.round((Date.parse(nextRenewal(day)) - Date.parse(day)) / DAY_MS));
}

// The team's cap for a day, from the calls the allowance year had used before it.
export function pacedDailyCap(usedBeforeToday: number, day: string): number {
  const left = Math.max(0, YEARLY_CALLS - usedBeforeToday);
  return Math.min(TEAM_DAILY_CALLS, Math.max(PACE_FLOOR_CALLS, Math.ceil(left / daysLeftInYear(day))));
}
// One member's account in a day.
export const MEMBER_DAILY_CALLS = 400;
// How the end of a year is kept (2026-12-25). Automatic work stops for the rest of the year once this
// share is used, then ordinary calls (exports, previews, Insert, drawings read again) once only
// YEAR_KEPT are left: those are for Update BOM, Update CAD and their commits, about ten a day
// through a season, so the BOM never stops because of pictures and exports. At the full allowance
// every call stops.
export const YEAR_BACKGROUND_STOP = 0.7;
export const YEAR_KEPT = 2_000;
