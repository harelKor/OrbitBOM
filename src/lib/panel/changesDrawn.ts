import type { DrawItem } from "./bridge";
import { samePlace } from "@/lib/versions/moves";

// An update's changes drawn on Onshape's own model (src/app/onshape/panel/changes): which copies are new, gone, moved
// or of another shape, and how each looks. Places are 4x4, row-major, metres, in the open tab. Pure.

// `shape`: which mesh; null when there's none to draw. `name`: tells apart parts that share one key (every length of a
// standard screw does).
export type Copy = { key: string; name: string | null; t: number[]; shape: string | null; path?: string[] };
export type Change = { id: string; key: string; name: string; change: "added" | "removed" | "modified"; geometry: boolean };
export type Role = "added" | "removed" | "changed" | "moved";
// `role` null: nothing happened to it. `was`: an old shape or place that's only shown with its change open.
export type Drawn = { copy: Copy; side: "old" | "now"; role: Role | null; id: string | null; was?: boolean };

// A part's 3D model key from a BOM change's (partKey in lib/onshape/bom.ts: "document|tab|part|name").
export const modelKeyOf = (key: string) => key.split("|").slice(0, 3).join(":");

const plain = (name: string) => name.replace(/ <\d+>$/, "").trim().toLowerCase();

export function drawnChanges(old: Copy[], now: Copy[], changes: Change[], together = false): Drawn[] {
  const of = new Map<string, Change[]>();
  for (const c of changes) of.set(c.key, [...(of.get(c.key) ?? []), c]);
  const changeOf = (p: Copy) => {
    const list = of.get(p.key) ?? [];
    return list.length < 2 ? list[0] : p.name === null ? undefined : list.find((c) => plain(c.name) === plain(p.name!));
  };
  const left = new Map<string, Copy[]>(); // the old copies of parts with a change, until a new one is found at their place
  for (const p of old) if (of.has(p.key)) left.set(p.key, [...(left.get(p.key) ?? []), p]);
  const out: Drawn[] = [];
  const unplaced = new Map<Change, Copy[]>();
  for (const p of now) {
    const c = changeOf(p);
    if (!c) {
      out.push({ copy: p, side: "now", role: null, id: null });
      continue;
    }
    if (c.change === "added") {
      out.push({ copy: p, side: "now", role: "added", id: c.id });
      continue;
    }
    const were = left.get(p.key) ?? [];
    const i = were.findIndex((o) => samePlace(o.t, p.t));
    const was = i >= 0 ? were.splice(i, 1)[0] : null;
    if (c.geometry) {
      out.push({ copy: p, side: "now", role: "changed", id: c.id });
      if (was) out.push({ copy: was, side: "old", role: "changed", id: c.id, was: true });
    } else if (was || together) out.push({ copy: p, side: "now", role: null, id: c.id });
    else unplaced.set(c, [...(unplaced.get(c) ?? []), p]);
  }
  // A copy with no old one at its place: as many as also went missing have moved, the rest are new.
  for (const [c, list] of unplaced) {
    const gone = (left.get(c.key) ?? []).filter((o) => changeOf(o) === c);
    list.forEach((p, i) => out.push({ copy: p, side: "now", role: i < gone.length ? "moved" : "added", id: c.id }));
    for (const o of gone.slice(0, list.length)) {
      out.push({ copy: o, side: "old", role: "moved", id: c.id, was: true });
      left.get(c.key)!.splice(left.get(c.key)!.indexOf(o), 1);
    }
  }
  for (const list of left.values())
    for (const o of list) {
      const c = changeOf(o);
      // Everything moved as one, or a changed part that also sits somewhere else: its old place is only for the slider.
      if (c && !(together && c.change === "modified")) out.push({ copy: o, side: "old", role: c.geometry ? "changed" : "removed", id: c.id, ...(c.geometry ? { was: true } : {}) });
    }
  return out;
}

export const COLOR: Record<Role, string> = { added: "#16a34a", changed: "#f97316", moved: "#2563eb", removed: "#dc2626" };
export const OLD = "#dc2626"; // the shape or place it had

// How it's all drawn. `open`: the change pressed in the list, the rest going quiet. `mix`: 0 its old shape, 1 its new one.
export function itemsOf(drawn: Drawn[], { open, mix }: { open: string | null; mix: number }): DrawItem[] {
  return drawn.flatMap((d): DrawItem[] => {
    const { shape, t } = d.copy;
    if (!shape) return [];
    const mine = open !== null && d.id === open;
    const draw = (color: string, alpha: number, behind: number): DrawItem[] => (alpha < 0.02 ? [] : [{ shape, t, color, alpha, behind }]);
    if (d.side === "old") {
      if (d.was) return mine ? draw(OLD, (1 - mix) * 0.95, (1 - mix) * 0.3) : [];
      return mine ? draw(OLD, 0.6, 0.35) : draw(OLD, open === null ? 0.4 : 0.1, open === null ? 0.15 : 0);
    }
    if (!d.role) return mine ? draw("#eab308", 0.5, 0.2) : [{ shape, t, mask: true }];
    // The new shape goes away under the old one only for a part that has an old one.
    const strong = mine && (d.role === "changed" || d.role === "moved") ? 0.05 + mix * 0.85 : 0.9;
    return mine ? draw(COLOR[d.role], strong, strong * 0.35) : draw(COLOR[d.role], open === null ? 0.75 : 0.15, open === null ? 0.15 : 0);
  });
}

// Two parts that run into each other, see-through so the overlap shows.
export const pairItems = (drawn: Drawn[], a: string, b: string): DrawItem[] =>
  drawn.flatMap((d): DrawItem[] => {
    const { shape, t, key } = d.copy;
    if (!shape || d.side === "old") return [];
    const color = key === a ? "#ef4444" : key === b ? "#38bdf8" : null;
    return [color ? { shape, t, color, alpha: 0.6, behind: 0.45 } : { shape, t, mask: true }];
  });

export const counts = (drawn: Drawn[]) => {
  const n: Record<Role, number> = { added: 0, changed: 0, moved: 0, removed: 0 };
  for (const d of drawn) if (d.role && !d.was) n[d.role]++;
  return n;
};
