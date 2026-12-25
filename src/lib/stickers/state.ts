import type { StickerMade } from "@/db/schema";
import { shapeChanged } from "@/lib/versions/shapeChanged";

// Is a scanned part still the right one? (plan/part-stickers.md §3)

// The part as it is now. A spare's `shapeSig` and `versionLabel` are those of the part it's a spare
// of: the copy itself is never updated.
export type PartNow = {
  name: string | null;
  quantity: number;
  material: string | null;
  shapeSig: string | null;
  versionLabel: string | null;
  gone: "removed" | "dismissed" | null;
  drawingChangedAt: string | null; // the drawing saved after release (part_drawings.lock)
};

export type Change = { label: "Shape" | "Amount" | "Name" | "Material" | "Drawing"; from?: string; to?: string };
export type Verdict = {
  // old / gone: red, don't use it. check: amber, the right shape but something else changed.
  tone: "right" | "check" | "old" | "gone" | "unknown";
  made: string | null;
  now: string | null;
  changes: Change[];
};

export function verdict(made: StickerMade, now: PartNow | null): Verdict {
  const v = (tone: Verdict["tone"], changes: Change[] = []): Verdict => ({ tone, made: made.versionLabel, now: now?.versionLabel ?? null, changes });
  if (!now || now.gone) return v("gone");
  const changes: Change[] = [];
  const old = shapeChanged(made.shapeSig, now.shapeSig);
  if (old) changes.push({ label: "Shape" });
  if (made.quantity !== now.quantity) changes.push({ label: "Amount", from: String(made.quantity), to: String(now.quantity) });
  if (made.name && now.name && made.name !== now.name) changes.push({ label: "Name", from: made.name, to: now.name });
  if ((made.material ?? "") !== (now.material ?? "")) changes.push({ label: "Material", from: made.material ?? "—", to: now.material ?? "—" });
  if (now.drawingChangedAt && now.drawingChangedAt > made.at) changes.push({ label: "Drawing" });
  if (old) return v("old", changes);
  // No fingerprint on one side (a part added by hand): nothing says the shape is the same.
  if (!made.shapeSig || !now.shapeSig) return v("unknown", changes);
  return v(changes.length ? "check" : "right", changes);
}
