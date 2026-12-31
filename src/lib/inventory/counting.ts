import { heldBy, type ItemUsage } from "./usage";

// Counting a drawer (Harel, 2026-12-31). An item's count holds the units systems have, so a typed count
// of the drawer adds those that aren't in it. But a system has its units from the moment the order came
// in, while they still lie in the drawer: 4 bearings that arrived for the Intake and were counted there
// are 4, not 8. So each system's units are told apart: the ones known to have left (in the robot, sent to
// assembly, taken with Take) and the rest, which are still in the drawer unless the member says otherwise.
// Plain maths, for the page and the server (countShelf in take.ts); the question is
// components/inventory/CountQuestion.tsx.

type Counted = { sheet?: boolean; usage?: Pick<ItemUsage, "parts"> | null };
// One system part's units, on one side. `key` says which part and which side: when some are taken while
// the question is open, they move to the other side and an old answer doesn't reach them.
export type HeldUnits = { key: string; name: string; n: number; here: boolean };
// What the member said, by key: true = in the drawer. What isn't named is as the app knows it.
export type DrawerAnswer = Record<string, boolean>;

// A sheet item's parts take shares of a sheet, so nothing of it is held.
export function heldUnits(item: Counted): HeldUnits[] {
  if (item.sheet) return [];
  const parts = item.usage?.parts ?? [];
  const oneRobot = new Set(parts.filter((p) => heldBy(p) > 0).map((p) => p.robotId)).size < 2;
  return parts.flatMap((p) => {
    const held = heldBy(p);
    const away = Math.min(Math.max(p.away ?? p.taken ?? 0, 0), held);
    const name = !p.systemName ? p.robotName : oneRobot ? p.systemName : `${p.robotName} · ${p.systemName}`;
    return [
      { key: `${p.partId}:here`, name, n: held - away, here: true },
      { key: `${p.partId}:away`, name, n: away, here: false },
    ].filter((u) => u.n > 0);
  });
}

const inDrawer = (u: HeldUnits, answer: DrawerAnswer) => answer[u.key] ?? u.here;

// The units a count of the drawer doesn't see: added to it.
export const elsewhere = (units: HeldUnits[], answer: DrawerAnswer = {}) => units.reduce((n, u) => n + (inDrawer(u, answer) ? 0 : u.n), 0);
// The systems' units said to be among the counted ones.
export const amongCounted = (units: HeldUnits[], answer: DrawerAnswer = {}) => units.reduce((n, u) => n + (inDrawer(u, answer) ? u.n : 0), 0);

// Two questions at most, however many systems: the units still in the drawer, and those that left it.
export type HeldGroup = { here: boolean; n: number; systems: { name: string; n: number; keys: string[] }[] };
export function heldGroups(units: HeldUnits[]): HeldGroup[] {
  return [true, false].flatMap((here) => {
    const systems: HeldGroup["systems"] = [];
    for (const u of units.filter((x) => x.here === here)) {
      const s = systems.find((x) => x.name === u.name);
      if (s) Object.assign(s, { n: s.n + u.n, keys: [...s.keys, u.key] });
      else systems.push({ name: u.name, n: u.n, keys: [u.key] });
    }
    return systems.length ? [{ here, n: systems.reduce((n, s) => n + s.n, 0), systems: systems.sort((a, b) => b.n - a.n) }] : [];
  });
}
