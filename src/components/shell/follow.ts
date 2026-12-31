"use client";

// The owner's Follow: which tab is followed, kept for this browser tab (Harel, 2026-12-31).
export type Following = { tab: string; name: string };
const KEY = "orbit:follow";
export const FOLLOW_EVENT = "orbit:follow";

export function following(): Following | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Following | null;
    return v && typeof v.tab === "string" && typeof v.name === "string" ? v : null;
  } catch {
    return null;
  }
}

export function setFollowing(f: Following | null) {
  try {
    if (f) sessionStorage.setItem(KEY, JSON.stringify(f));
    else sessionStorage.removeItem(KEY);
  } catch {}
  window.dispatchEvent(new Event(FOLLOW_EVENT));
}
