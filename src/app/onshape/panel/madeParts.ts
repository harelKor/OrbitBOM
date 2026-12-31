import { statusText } from "@/config/statuses";
import { computeStatus, hasProgress, isBought, isDone, type StatusInput } from "@/lib/status";

// The panel's warning that parts here are being made (Harel, 2026-12-31): a CAD member changing them
// in Onshape should know the shop already has them. Pure, so it's tested without a database.

export type MadeRow = StatusInput & { id: string; name: string; inBatch: boolean };
export type MadePart = { id: string; name: string; status: string; done: boolean };

// Statuses that say nothing has been made yet. A Released part counts once it's in a fab batch.
const NOT_YET: string[] = ["Not Started", "Released", "Secondary Production"];

// The in-house parts in a batch, past Released, or with pieces counted: the ones still being made
// first, then the made ones, each by name.
export function madeParts(rows: MadeRow[]): MadePart[] {
  const out: MadePart[] = [];
  for (const r of rows) {
    if (r.classification !== "inhouse" || isBought(r)) continue;
    const status = computeStatus(r);
    const batched = status === "Released" && r.inBatch && !hasProgress(r);
    if (NOT_YET.includes(status) && !batched && !hasProgress(r)) continue;
    // A Released part in a batch nobody started reads as its batch does.
    const shown = batched ? "Batched" : statusText(status);
    out.push({ id: r.id, name: r.name, status: shown, done: isDone(r) });
  }
  return out.sort((a, b) => Number(a.done) - Number(b.done) || a.name.localeCompare(b.name));
}
