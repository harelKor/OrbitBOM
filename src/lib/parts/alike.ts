// "Set up" answers for alike parts at once (Harel, 2026-12-31): a system's 36 parts to set up are often
// five hex shafts of one size and six plates of one thickness. Alike = the same kind of stock at the same
// size, with the same setup worked out for it. Pure; the facts come from review.ts setupFacts.
import type { Shape, ShapeKind } from "@/lib/review/shape";
import { missingFabSetup } from "./fabSetup";

type Added = { machine: string; qa: boolean }[];
export type SetupValues = {
  classification: "inhouse" | "cots" | "external" | "undefined";
  material: string | null;
  inventoryItemId: string | null;
  process1: string | null;
  addedProcesses: Added;
};
// `look`: the shape read from the 3D model (null: not in it yet). `change`: what the suggestion sets.
export type SetupFact = { look: Shape | null; onshapeMaterial: string | null; change: Partial<SetupValues>; reason: string | null };

type Part = SetupValues & { id: string; quantity: number; shelfSuggestion?: { itemId: string } | null };

// The setup a part would get: its own, with the suggestion over it. A bought part with none takes the
// shelf item its name points to, as its card offers.
export function valuesOf(p: Part, fact: SetupFact | undefined): SetupValues {
  const v: SetupValues = { classification: p.classification, material: p.material, inventoryItemId: p.inventoryItemId, process1: p.process1, addedProcesses: p.addedProcesses.map(({ machine, qa }) => ({ machine, qa })), ...fact?.change };
  if (v.classification === "cots" && !v.inventoryItemId && p.shelfSuggestion) v.inventoryItemId = p.shelfSuggestion.itemId;
  return v;
}

// Whether OK leaves nothing to set up: a bought part has its item, a made one its machine and material.
export const isComplete = (v: SetupValues) => (v.classification === "cots" ? !!v.inventoryItemId : v.classification !== "undefined" && !missingFabSetup(v));

// The size stock is bought by: across the flats, the tube's two sides, a plate's thickness. A block has none.
const mm = (n: number | undefined) => (n === undefined ? null : String(Math.round(n * 10) / 10));
export function stockSizeOf(s: Shape): string | null {
  if (s.kind === "plate") return mm(s.t);
  if (s.kind === "block") return null;
  const [a, b] = [mm(s.d1), mm(s.d2)];
  return s.kind === "box-tube" && a && b ? `${b} × ${a}` : a;
}

export type AlikeKind = ShapeKind | "bought" | "unknown";
export type AlikeRow<P> = { key: string; kind: AlikeKind; size: string | null; values: SetupValues; reason: string | null; parts: P[] };

// One row per kind of part, the biggest ones that need only an OK first. `apart`: parts the member took
// out of their row, each on its own.
export function alikeRows<P extends Part>(parts: readonly P[], facts: Record<string, SetupFact>, nameOf: (p: P) => string, apart: ReadonlySet<string> = new Set()): AlikeRow<P>[] {
  const rows = new Map<string, AlikeRow<P>>();
  for (const p of parts) {
    const fact = facts[p.id];
    const values = valuesOf(p, fact);
    const bought = values.classification === "cots";
    const kind: AlikeKind = bought ? "bought" : (fact?.look?.kind ?? "unknown");
    const size = !bought && fact?.look ? stockSizeOf(fact.look) : null;
    const setup = [values.classification, values.material, values.inventoryItemId, values.process1, values.addedProcesses.map((a) => a.machine)];
    // A bought part is its item; with none yet, its name says which ones are the same.
    const alike = bought ? (values.inventoryItemId ?? nameOf(p).trim().toLowerCase()) : JSON.stringify([kind, size, fact?.onshapeMaterial ?? null, setup]);
    const key = apart.has(p.id) ? `one:${p.id}` : `${bought ? "bought" : "made"}:${alike}`;
    const row = rows.get(key);
    if (row) row.parts.push(p);
    else rows.set(key, { key, kind, size, values, reason: fact?.reason ?? null, parts: [p] });
  }
  return [...rows.values()].sort((a, b) => Number(isComplete(b.values)) - Number(isComplete(a.values)) || b.parts.length - a.parts.length);
}
