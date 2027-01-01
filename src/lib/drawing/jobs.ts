// What a part's drawing asks of whoever makes it (Harel, 2027-01-01): its taps, fits and countersinks, whether
// both of its faces are cut, and the sizes CAD's QA will check. Read from the sheet as it is shown. Pure.

import type { DrawingEdits } from "@/db/schema";
import { COUNTERSINK, qaMarks } from "./checks";
import { dimLabel, noteLabel, oneLine } from "./layout";
import type { Part } from "./read";
import type { Drawing } from "./types";

export type JobKind = "tap" | "sink" | "fit";
export type PartJobs = {
  jobs: { kind: JobKind; text: string }[];
  bothFaces?: true; // a hole or step opens only to the back
  sizes: string[]; // what QA checks on the drawing
};

export function drawingJobs(part: Part, shown: Pick<Drawing, "dims" | "notes">, edits: Pick<DrawingEdits, "qa" | "qaOff">, machines: readonly string[] = []): PartJobs {
  const jobs: PartJobs["jobs"] = [];
  for (const n of shown.notes) {
    const text = oneLine(noteLabel(n));
    if (!text) continue;
    if (n.kind === "tap" || /\btapped\b/i.test(text)) jobs.push({ kind: "tap", text });
    else if (COUNTERSINK.test(text)) jobs.push({ kind: "sink", text });
    else if (n.kind === "fit") jobs.push({ kind: "fit", text });
  }
  for (const d of shown.dims) if (d.after && COUNTERSINK.test(d.after)) jobs.push({ kind: "sink", text: dimLabel(d) });
  if (machines.includes("countersunk") && !jobs.some((j) => j.kind === "sink")) jobs.push({ kind: "sink", text: "" });
  const marked = new Set(qaMarks(shown, edits));
  const sizes = [...shown.dims.filter((d) => marked.has(d.id)).map(dimLabel), ...shown.notes.filter((n) => marked.has(n.id)).map((n) => oneLine(noteLabel(n)))].filter((t) => t.trim());
  const back = part.kind === "plate" && part.front.holes.some((h) => h.back);
  return { jobs, ...(back && { bothFaces: true as const }), sizes: [...new Set(sizes)] };
}

// "Before you press Start" on the CNC: the team's own lessons from its faults log, only the ones these parts
// call for. Nothing special about them = no lines, and the window doesn't open by itself.
export type StartLine = { key: "faces" | "sinks" | "fits"; fits?: { name: string; leave: string }[] };
// Stock left on a fit, in the order the team steps down to it: cut at 0 first, measure, then these.
const LEAVE: [RegExp, string, string][] = [
  [/heavy press/i, "Heavy press", "−0.02"],
  [/light press/i, "Light press", "−0.05"],
  [/precise slip/i, "Precise slip", "−0.1"],
];
export function startLines(all: readonly PartJobs[]): StartLine[] {
  const jobs = all.flatMap((p) => p.jobs);
  const fits = LEAVE.filter(([is]) => jobs.some((j) => j.kind === "fit" && is.test(j.text))).map(([, name, leave]) => ({ name, leave }));
  return [
    ...(all.some((p) => p.bothFaces) ? [{ key: "faces" as const }] : []),
    ...(jobs.some((j) => j.kind === "sink") ? [{ key: "sinks" as const }] : []),
    ...(fits.length ? [{ key: "fits" as const, fits }] : []),
  ];
}
