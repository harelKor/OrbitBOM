// Find it (Harel, 2027-01-02): five items a day, the same ones for everyone; tap the drawer each is in on the
// shop map. Pure: which items, and what an answer is worth.

export const ITEMS_A_DAY = 5;
export const RIGHT = 3; // the very drawer
export const NEAR = 1; // another drawer of the same zone
// Fewer places than this on the map and there is no game yet.
export const LEAST = 3;

export type Findable = { id: string; place: string; picture: boolean };

// FNV-1a with a last stir, so one day's order says nothing about the next one's.
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}

// The day's order of everything that can be asked. An item's turn is its own, so one added, moved or taken
// down during the day changes only itself.
const inOrder = (items: readonly Findable[], day: string) => [...items].sort((a, b) => Number(b.picture) - Number(a.picture) || hash(`${day}|${a.id}`) - hash(`${day}|${b.id}`));

// The day's items: ones with a picture first, each from a place of its own.
export function itemsOfDay<T extends Findable>(items: readonly T[], day: string): T[] {
  const out: T[] = [];
  const places = new Set<string>();
  for (const i of inOrder(items, day) as T[]) {
    if (places.has(i.place)) continue;
    places.add(i.place);
    out.push(i);
    if (out.length === ITEMS_A_DAY) break;
  }
  return out.length >= LEAST ? out : [];
}

// What a tap is worth. `zoneOf`: the zone a place is in (itself for a zone).
export function pointsFor(tapped: string | null, place: string, zoneOf: (id: string) => string | undefined): number {
  if (!tapped) return 0;
  if (tapped === place) return RIGHT;
  const zone = zoneOf(place);
  return zone && zoneOf(tapped) === zone ? NEAR : 0;
}

const before = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
// Days in a row played, up to today (or yesterday, while today's round is still open).
export function streak(days: Iterable<string>, today: string): number {
  const played = new Set(days);
  let day = played.has(today) ? today : before(today);
  let n = 0;
  for (; played.has(day); day = before(day)) n++;
  return n;
}

const israel = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit" });
export const today = (now = new Date()) => israel.format(now);
