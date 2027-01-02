"use client";

import { useEffect, useState } from "react";

// A member's picture beside their name (Harel, 2026-12-31): the one the team gave them or their Google one, else their
// initials on a colour of their own. `src` when the page has it; otherwise looked up by name from
// /api/members/pictures, asked once per page load and shared by every avatar.
let people: Promise<Map<string, string | null>> | null = null;
const lookup = () =>
  (people ??= fetch("/api/members/pictures")
    .then((r) => (r.ok ? r.json() : { people: [] }))
    .then((j: { people: { name: string; picture: string | null }[] }) => new Map(j.people.map((p) => [p.name.trim().toLowerCase(), p.picture])))
    .catch(() => new Map()));

const HUES = [210, 260, 330, 20, 150, 190, 45, 290];
const hueOf = (name: string) => HUES[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length];
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => [...w][0] ?? "")
    .join("")
    .toUpperCase();

export function Avatar({ name, src, size = 24, className = "" }: { name: string; src?: string | null; size?: number; className?: string }) {
  const [looked, setLooked] = useState<string | null | undefined>(undefined);
  const [broken, setBroken] = useState<string | null>(null); // the picture that failed; a new one gets its try
  useEffect(() => {
    if (src !== undefined) return;
    let live = true;
    lookup().then((m) => live && setLooked(m.get(name.trim().toLowerCase()) ?? null));
    return () => {
      live = false;
    };
  }, [name, src]);
  const found = src !== undefined ? src : looked;
  const box = { width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.4)) };
  if (found && broken !== found)
    // eslint-disable-next-line @next/next/no-img-element -- Google's picture links, not optimisable
    return <img src={found} alt="" width={size} height={size} referrerPolicy="no-referrer" onError={() => setBroken(found)} className={`inline-block shrink-0 rounded-full object-cover ring-1 ring-black/10 ${className}`} style={box} />;
  return (
    <span aria-hidden translate="no" className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white ring-1 ring-black/10 ${className}`} style={{ ...box, background: `oklch(0.55 0.15 ${hueOf(name)})` }}>
      {initials(name)}
    </span>
  );
}
