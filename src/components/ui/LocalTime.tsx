"use client";

import { useSyncExternalStore } from "react";
import { useLang } from "@/components/shell/Hebrew";

const noop = () => () => {};

// A time in the viewer's own locale and time zone. The server (UTC, another locale) would write
// it differently and break hydration, so until the page is live in the browser it shows the date.
// "ago" is how long ago ("5 min ago"), the full date on hover, like Onshape's comments.
// "day" is the date alone, short ("4 Nov"), with the year only when it isn't this year's.
// In Hebrew mode the day and month names are Hebrew (he-IL); the "ago" words come from the word list.
export function LocalTime({ at, style = "medium" }: { at: string; style?: "medium" | "full" | "day" | "ago" }) {
  const browser = useSyncExternalStore(noop, () => true, () => false);
  const locale = useLang() === "he" ? "he-IL" : undefined;
  if (!browser) return <>{at.slice(0, 10)}</>;
  const d = new Date(at);
  if (style === "ago") return <Ago d={d} locale={locale} />;
  if (style === "day")
    return <>{d.toLocaleDateString(locale, { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) })}</>;
  return <>{d.toLocaleString(locale, { dateStyle: style, timeStyle: "short" })}</>;
}

// The minute it is now, ticking once a minute while something shows "… ago".
const minute = (fire: () => void) => {
  const t = setInterval(fire, 60_000);
  return () => clearInterval(t);
};
const thisMinute = () => Math.floor(Date.now() / 60_000);

function Ago({ d, locale }: { d: Date; locale?: string }) {
  const now = useSyncExternalStore(minute, thisMinute, thisMinute);
  const m = now - Math.floor(d.getTime() / 60_000);
  const text = m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : m < 7 * 1440 ? `${Math.floor(m / 1440)} d ago` : d.toLocaleDateString(locale, { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
  return <span title={d.toLocaleString(locale, { dateStyle: "full", timeStyle: "short" })}>{text}</span>;
}
