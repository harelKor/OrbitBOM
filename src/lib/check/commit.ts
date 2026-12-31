import { pairKey, type Clash } from "./types";
import { weigh, type PartFacts, type WeighInput } from "./weight";

// The Commit window's two warnings (Harel, 2026-12-31): the overlaps this commit brings in and what
// it does to the weight, worked out with the Design check's own maths (clash.ts, weight.ts) on the
// stored meshes, in the CAD member's browser. They only warn: Commit is never held back by them.

type Placed = { k: string; t: number[] };

// Copies' places rounded to a hundredth of a mm (as versionDiff.ts compares them), sorted.
const placeOf = (t: number[]) => t.map((x, i) => (i % 4 === 3 && i < 12 ? Math.round(x * 1e5) : Math.round(x * 1e4))).join(",");
function placesByKey(list: Placed[]) {
  const out = new Map<string, string[]>();
  for (const p of list) out.set(p.k, [...(out.get(p.k) ?? []), placeOf(p.t)]);
  for (const v of out.values()) v.sort();
  return out;
}

// The parts this commit touches: those the check lists (shape or count changed, added), and those
// whose copies sit somewhere else now, which the check's list doesn't name but which can run into
// something just the same. Only pairs with one of these in them can be new overlaps.
export function touchedKeys(old: Placed[], now: Placed[], changed: Iterable<string>): Set<string> {
  const out = new Set(changed);
  const before = placesByKey(old);
  for (const [k, places] of placesByKey(now)) {
    const was = before.get(k);
    if (!was || was.join("|") !== places.join("|")) out.add(k);
  }
  return out;
}

// The overlaps in the new model that weren't there before: a pair with a touched part in it, not
// one the Design check counts as usual (a screw in its hole, gear teeth, a belt on its pulley), not
// marked fine on the CAD page, and not overlapping in the old model (`before`: the old model's
// overlaps among the same pairs). A part added by the commit wasn't there, so its pairs are new.
export function newClashes(now: Clash[], before: Clash[], touched: Set<string>, ignored: Set<string> = new Set()): Clash[] {
  const had = new Set(before.map((c) => pairKey(c.a, c.b)));
  return now.filter((c) => !c.expected && !c.same && (touched.has(c.a) || touched.has(c.b)) && !ignored.has(pairKey(c.a, c.b)) && !had.has(pairKey(c.a, c.b)));
}

// One model's weight as the Design check weighs it: each placed copy's volume (cm³) under its part.
export type PlacedVolume = { key: string; cm3: number };
export function weighPlaced(list: PlacedVolume[], names: Record<string, string>, facts: Record<string, PartFacts>) {
  const rows = new Map<string, WeighInput>();
  for (const { key, cm3 } of list) {
    const row = rows.get(key) ?? { key, name: names[key] ?? "Unnamed part", systemId: null, count: 0, volumeCm3: cm3 };
    row.count++;
    rows.set(key, row);
  }
  return weigh([...rows.values()], new Map(Object.entries(facts)));
}

// Before and after in grams; `guessed`: parts of the new model weighed with no material known
// (counted as aluminium, as on the Design check), so the number may be off until they get one.
export type WeightChange = { beforeG: number; afterG: number; deltaG: number; guessed: number };
export function weightChange(old: PlacedVolume[], now: PlacedVolume[], names: Record<string, string>, facts: Record<string, PartFacts>): WeightChange {
  const a = weighPlaced(old, names, facts);
  const b = weighPlaced(now, names, facts);
  const oldKeys = new Set(old.map((p) => p.key));
  return { beforeG: a.totalG, afterG: b.totalG, deltaG: b.totalG - a.totalG, guessed: b.parts.filter((p) => p.source === "guess" && !oldKeys.has(p.key)).length };
}

// "+0.42 kg", "−0.05 kg", "0 kg": a commit's change, in kg to the hundredth.
export const signedKg = (g: number) => {
  const kg = Math.round(g / 10) / 100;
  return kg > 0 ? `+${kg.toFixed(2)} kg` : kg < 0 ? `−${Math.abs(kg).toFixed(2)} kg` : "0 kg";
};
export const kg = (g: number) => `${(Math.round(g / 100) / 10).toFixed(1)} kg`;
