import type { WeightGroup, WeightRow } from "./types";

// What the wiring weighs (Harel, 2027-01-01: "so we can better check the total weight after CAD"). The CAD
// has no wires, so the Design check's total was the robot without them. Pure.

// A weight a member typed from the scale is kept beside the parts' (`part_weights`), by the thing's name and
// not by robot: a PDP weighs the same on every one.
export const WEIGHT_KEY = "wiring:";
export const weightKey = (name: string) => `${WEIGHT_KEY}${name}`;

export type Weighed = WeightRow & { g: number; typed: boolean };
export type WiringWeight = {
  totalG: number; // what the robot gains: not the battery's side, nor what the CAD already has
  groups: { group: WeightGroup; g: number; rows: Weighed[] }[];
  apart: Weighed[]; // the battery's side and what the CAD has
  guessedG: number; // how much of the total is an estimate nobody weighed
};

export const WEIGHT_GROUPS: WeightGroup[] = ["wire", "connector", "holding", "box"];

// `typed`: grams by name, one piece or one metre.
export function weighWiring(rows: WeightRow[], typed: Record<string, number> = {}): WiringWeight {
  const all: Weighed[] = rows.map((r) => {
    const set = typed[r.name];
    const eachG = set ?? r.eachG;
    return { ...r, eachG, g: eachG * r.amount, typed: set != null };
  });
  const counted = all.filter((r) => !r.inCad && !r.battery);
  const sum = (l: Weighed[]) => l.reduce((t, r) => t + r.g, 0);
  return {
    totalG: sum(counted),
    groups: WEIGHT_GROUPS.map((group) => {
      const own = counted.filter((r) => r.group === group).sort((a, b) => b.g - a.g);
      return { group, g: sum(own), rows: own };
    }).filter((g) => g.rows.length),
    apart: all.filter((r) => r.inCad || r.battery),
    guessedG: sum(counted.filter((r) => r.from === "estimate" && !r.typed)),
  };
}
