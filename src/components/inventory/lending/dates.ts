"use client";

import { useSyncExternalStore } from "react";

// Lend dates are plain days (YYYY-MM-DD), shown the same on the server and in the browser.
export function dayLabel(day: string, withYear = false) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(withYear && { year: "numeric" }), timeZone: "UTC" });
}

// Today in this device's time zone, as YYYY-MM-DD.
export function localDay(at = new Date()) {
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

// Today, only in the browser (null while the server renders), so "overdue" can't break hydration.
const noop = () => () => {};
export function useToday(): string | null {
  return useSyncExternalStore(noop, () => localDay(), () => null);
}
