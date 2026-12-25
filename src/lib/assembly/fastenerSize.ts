// A screw's real size in mm from its name, for Build mode's picture at true size.
import { parseFastener, type Fastener } from "@/lib/inventory/fastener";

const NUMBERED: Record<string, number> = { "#4": 2.84, "#6": 3.51, "#8": 4.17, "#10": 4.83, "#12": 5.49 };
const inches = (s: string) => s.split(/[ -]/).reduce((sum, p) => sum + (p.includes("/") ? Number(p.split("/")[0]) / Number(p.split("/")[1]) : Number(p)), 0);

export type ScrewSize = { d: number; length: number; head: Fastener["head"] };

export function screwSize(name: string): ScrewSize | null {
  const f = parseFastener(name);
  if (f?.kind !== "screw" || !f.thread || !f.length) return null;
  const metric = /^M(\d+(?:\.\d+)?)/.exec(f.thread);
  const size = f.thread.split("-")[0];
  const d = metric ? Number(metric[1]) : (NUMBERED[size] ?? (size.includes("/") ? inches(size) * 25.4 : NaN));
  const length = f.length.endsWith('"') ? inches(f.length.slice(0, -1)) * 25.4 : Number(f.length);
  return d > 0 && length > 0 && length < 300 ? { d, length, head: f.head } : null;
}

// Screws, nuts and washers: what a step's "Screws" line lists.
export const isFastener = (name: string) => {
  const k = parseFastener(name)?.kind;
  return k === "screw" || k === "nut" || k === "washer";
};
