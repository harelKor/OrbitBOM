import type { Priority } from "@/config/priorities";
import { PRIORITIES } from "@/config/priorities";
import { batchWaiting, fabStage, partCut, stockOf } from "@/lib/fab";
import { computeStatus, statusMachine, type StatusInput } from "@/lib/status";

// What a member is making of one material on one machine is one batch (Harel, 2026-12-30: "automatically
// batch parts with the same material that are in the 'You're making'"). Pure: gatherMine.ts saves it.
type Part = StatusInput & { material: string | null };
export type MyBatch = {
  id: string;
  machine: string;
  createdAt: string;
  priority: Priority;
  parts: Part[];
  // It has a G-code file or a layout: made for just its own parts, so it takes none and joins none.
  planned: boolean;
  // Something is kept against it (a sheet it took, minutes given): others may join it, it joins none.
  kept: boolean;
};

// The one stock of a batch that is being made at its machine, else null: not started, all made and
// waiting for its answer, or of several stocks.
export function makingStock(machine: string, parts: readonly Part[]): string | null {
  const making = parts.some((p) => fabStage(p) === "inProcess" && computeStatus(p) !== "Post Processing" && statusMachine(p) === machine && partCut(p, machine) !== "cut");
  if (!making || batchWaiting(machine, parts).length) return null;
  const [stock, ...others] = new Set(parts.map(stockOf));
  return others.length ? null : (stock ?? null);
}

export type Gathered = { into: string; from: string[]; priority: Priority };

// Which of a member's batches go into which: the one with something kept, else the oldest, takes the
// rest, and the most urgent priority among them.
export function gather(batches: readonly MyBatch[]): Gathered[] {
  const same = new Map<string, MyBatch[]>();
  for (const b of batches) {
    const stock = b.planned ? null : makingStock(b.machine, b.parts);
    if (stock) same.set(`${b.machine}\n${stock}`, [...(same.get(`${b.machine}\n${stock}`) ?? []), b]);
  }
  return [...same.values()].flatMap((list) => {
    const [into] = [...list].sort((a, b) => Number(b.kept) - Number(a.kept) || Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
    const from = list.filter((b) => b !== into && !b.kept);
    const priority = PRIORITIES.find((p) => [into, ...from].some((b) => b.priority === p))!;
    return from.length ? [{ into: into.id, from: from.map((b) => b.id), priority }] : [];
  });
}
