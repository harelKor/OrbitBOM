import { boxKey, cableKey } from "./ticks";
import type { BoxGroup, Cable, CablePiece, P3, WiringData } from "./types";

// The wiring as lists: every component with what goes to it. Pure.

export type ComponentGroup = BoxGroup | "motor";
// `key`: its own tick ("it's on the robot"). A motor is on the robot already, so its tick is its cables'.
export type Component = { name: string; group: ComponentGroup; at: P3 | null; assumed?: string; cables: Cable[]; keys: string[]; power: Cable | null };

export function components(data: Pick<WiringData, "boxes" | "cables">): { group: ComponentGroup; items: Component[] }[] {
  const of = (name: string) => data.cables.filter((c) => c.from === name || c.to === name);
  const boxes: Component[] = data.boxes.map((b) => {
    const cables = of(b.name);
    return { name: b.name, group: b.group, at: b.at, assumed: b.assumed, cables, keys: [boxKey(b.name)], power: cables.find((c) => c.ch !== undefined && c.to === b.name) ?? null };
  });
  const motors: Component[] = data.cables
    .filter((c) => c.motor)
    .sort((a, b) => (a.ch ?? 0) - (b.ch ?? 0))
    .map((c) => {
      const cables = of(c.to ?? c.name);
      return { name: c.to ?? c.name, group: "motor", at: null, cables, keys: cables.map(cableKey), power: c };
    });
  return (["power", "control", "can", "camera", "motor"] as const).map((group) => ({ group, items: (group === "motor" ? motors : boxes).filter((i) => i.group === group) })).filter((g) => g.items.length);
}

// A cable's pieces by where they run: red and black side by side on one line.
export type Leg = { from: string; to: string; red?: number; black?: number; cut?: number };
export function legs(pieces: CablePiece[]): Leg[] {
  const out: Leg[] = [];
  for (const p of pieces) {
    const side = p.pole === "+" ? "red" : p.pole === "-" ? "black" : "cut";
    const same = side === "cut" ? undefined : out.find((l) => l.from === p.from && l.to === p.to && l[side] === undefined && l.cut === undefined);
    if (same) same[side] = p.cut;
    else out.push({ from: p.from, to: p.to, [side]: p.cut });
  }
  return out;
}

export type CableGroup = "main" | "power" | "small" | "net" | "usb" | (string & {});
// Cables by what they are, each CAN line by itself; in channel order, else the order they're laid in.
export function cableGroups(data: Pick<WiringData, "cables" | "steps">, search = ""): { group: CableGroup; bus: boolean; cables: Cable[] }[] {
  const q = search.trim().toLowerCase();
  const order = new Map(data.steps.flatMap((s) => s.c).map((id, i) => [id, i]));
  const by = new Map<string, Cable[]>();
  for (const c of data.cables) {
    if (q && !`${c.name} ${c.ch ?? ""} ${c.awg ?? ""}`.toLowerCase().includes(q)) continue;
    const k = c.bus ? `bus ${c.bus}` : c.kind;
    const l = by.get(k);
    if (l) l.push(c);
    else by.set(k, [c]);
  }
  const RANK = ["main", "power", "small"];
  const rank = (k: string) => (RANK.includes(k) ? RANK.indexOf(k) : k.startsWith("bus ") ? 3 : 4);
  return [...by]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([k, cables]) => ({ group: k.replace(/^bus /, ""), bus: k.startsWith("bus "), cables: cables.sort((a, b) => (a.ch ?? 99) - (b.ch ?? 99) || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)) }));
}

// The PDP as you look down on it from the robot's front: which channels are on each side, front edge first.
export function pdpSides(data: Pick<WiringData, "ports" | "cables">): { left: { ch: number; cable: Cable | null }[]; right: { ch: number; cable: Cable | null }[] } {
  const xs = data.ports.map((p) => p.at[0]);
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  const row = (left: boolean) =>
    data.ports
      .filter((p) => p.at[0] > mid === left)
      .sort((a, b) => a.at[1] - b.at[1])
      .map((p) => ({ ch: p.ch, cable: data.cables.find((c) => c.ch === p.ch) ?? null }));
  return { left: row(true), right: row(false) };
}

// A CAN line as the devices it passes, in order.
export function canLines(data: Pick<WiringData, "cables" | "steps">): { bus: string; stops: string[]; cables: Cable[] }[] {
  return cableGroups(data)
    .filter((g) => g.bus)
    .map((g) => ({ bus: g.group, cables: g.cables, stops: g.cables.length ? [g.cables[0].from ?? "", ...g.cables.map((c) => c.to ?? "")] : [] }));
}
