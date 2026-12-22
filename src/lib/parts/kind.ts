import { COTS_PROCESS, getMachine } from "@/config/machines";
import { processMachines, type StatusInput } from "@/lib/status";

// What type of part it is, for its checklists (Harel, 2026-12-22): the drawing, release and QA
// lists each differ by it. How it's made wins over what it's made from: a tube put on the lathe is
// checked as a turned part. Null: none of these (a milled block), checked by the general lines only.
export const PART_KINDS = ["plate", "tube", "turned", "print", "bought"] as const;
export type PartKind = (typeof PART_KINDS)[number];

export const KIND_LABELS: Record<PartKind, string> = {
  plate: "Plates",
  tube: "Tubes",
  turned: "Shafts and turned parts",
  print: "Prints",
  bought: "Bought parts",
};

const TUBES = ["square-tubes", "round-tubes"];
const PLATES = ["aluminum-plates", "polycarbonate", "wood-composites"];

// `machines`: the ones that matter to the caller (at a mid-way QA, only those done so far).
// `category`: the inventory category of its material.
export function partKind({ cots, machines, category }: { cots: boolean; machines: string[]; category: string | null }): PartKind | null {
  // A part bought as its Process 1, before anything was done to it here, is checked as bought too.
  if (cots || (machines.length && machines.every((m) => m === COTS_PROCESS))) return "bought";
  if (machines.some((m) => getMachine(m)?.kind === "print")) return "print";
  if (machines.includes("lathe")) return "turned";
  if (category === "shafts") return "turned";
  if (category && TUBES.includes(category)) return "tube";
  if (category && PLATES.includes(category)) return "plate";
  return null;
}

type Made = { classification: string } & Pick<StatusInput, "process1" | "addedProcesses">;

// Made here or at a factory by a machine: it gets a drawing. Prints and bought parts don't
// (Harel, 2026-12-21).
export const getsDrawing = (p: Made) => p.classification !== "cots" && processMachines(p).some((m) => m !== COTS_PROCESS && getMachine(m)?.kind !== "print");

// A lathe part can't be released without one (Harel, 2026-12-22); the others only warn.
export const LATHE_NEEDS_DRAWING = "A lathe part needs a drawing before it can be released.";
export const mustHaveDrawing = (p: Made) => p.classification !== "cots" && processMachines(p).includes("lathe");
