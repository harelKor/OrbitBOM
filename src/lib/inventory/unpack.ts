import type { PartChanges } from "@/lib/parts/changes";

// Unpack's lists (Harel, 2026-12-31): order lines on their way, one job per item. A bag ordered for
// three systems is asked about once and shared out over their lines, and what didn't come can be
// unpacked from the next box. Pure.

export type ArrivalLine = {
  partId: string;
  key: string; // the lines of one item (or of one part that has no item yet) share it
  itemId: string | null; // null: not in the inventory yet, or never on the shelf (bought as Process 1)
  title: string;
  thumbUrl: string | null;
  robot: string | null;
  system: string | null;
  amount: number; // still to come
  removed?: boolean; // CAD removed the part since
  done?: boolean; // all of it came
};
export type ArrivalGroup = { key: string; itemId: string | null; title: string; thumbUrl: string | null; lines: ArrivalLine[]; left: number };

// What still waits, by item, in the lines' order (the soonest delivery first).
export function waitingGroups(lines: ArrivalLine[]): ArrivalGroup[] {
  const by = new Map<string, ArrivalGroup>();
  for (const l of lines) {
    if (l.done) continue;
    const g = by.get(l.key) ?? { key: l.key, itemId: l.itemId, title: l.title, thumbUrl: null, lines: [], left: 0 };
    g.lines.push(l);
    g.left += l.amount;
    g.thumbUrl ??= l.thumbUrl;
    by.set(l.key, g);
  }
  return [...by.values()].filter((g) => g.left > 0);
}

// The lines after some came (`edits`: what spreadArrived saved): a line all of which came is done, one
// that got some waits for the rest.
export function afterArrival(lines: ArrivalLine[], edits: { id: string; changes: PartChanges }[]): ArrivalLine[] {
  const by = new Map(edits.map((e) => [e.id, e.changes]));
  return lines.map((l) => {
    const e = by.get(l.partId);
    if (!e) return l;
    const amount = Math.max(0, l.amount - (e.arrivedQty ?? l.amount));
    return amount > 0 ? { ...l, amount } : { ...l, amount: 0, done: true };
  });
}

// "Robot A · Drive, Intake" for a list row.
export function whoFor(lines: ArrivalLine[]): string {
  const robots = new Map<string, Set<string>>();
  for (const l of lines) {
    const systems = robots.get(l.robot ?? "") ?? new Set<string>();
    if (l.system) systems.add(l.system);
    robots.set(l.robot ?? "", systems);
  }
  return [...robots].map(([robot, systems]) => [robot, [...systems].join(", ")].filter(Boolean).join(" · ")).filter(Boolean).join("; ");
}
