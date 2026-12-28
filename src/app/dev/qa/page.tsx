import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { notFound } from "next/navigation";
import { readBodies } from "@/lib/drawing/brep";
import { DIM_LABELS, qaMarks } from "@/lib/drawing/checks";
import { applyEdits, dimLabel, noteLabel, oneLine, partDrawing } from "@/lib/drawing/layout";
import { readPart } from "@/lib/drawing/read";
import { checklist } from "@/lib/qa/checklist";
import { SandboxQa } from "./SandboxQa";

// The QA window on the drawing engine's test plate, with made-up lines, some of them Claude's:
// local dev has no such part. Development only; nothing saves.
export default function DevQaPage() {
  if (process.env.NODE_ENV === "production") notFound();
  const dir = join(process.cwd(), "src/lib/drawing/fixtures");
  const fixture = (kind: string) => JSON.parse(gunzipSync(readFileSync(join(dir, `plate.${kind}.json.gz`))).toString());
  const part = readPart(readBodies(fixture("bodydetails"), fixture("tessellatededges"))[0])!;
  const shown = applyEdits(partDrawing(part, { name: "" }), {});
  const text = (id: string) => shown.dims.filter((d) => d.id === id).map(dimLabel)[0] ?? shown.notes.filter((n) => n.id === id).map((n) => oneLine(noteLabel(n)))[0];
  const tap = shown.notes.find((n) => n.kind === "tap");
  const { lines, off } = checklist({
    ctx: { cots: false, machines: ["cnc"], category: "aluminum-plates", group: null, kind: "plate", final: true, drawing: true },
    stage: "final",
    team: [
      { id: "burrs", text: "No burrs or sharp corners", rule: { type: "made" } },
      { id: "thick", text: "Plate thickness", rule: { kinds: ["plate"] } },
      { id: "taps", text: "All taps and countersinks are done", rule: { kinds: ["plate"] } },
    ],
    own: [
      { id: "c1", text: "The screw goes all the way in", place: tap && [tap.id], ai: { name: "Claude Opus 5.6", why: "A tap stopped short holds the screw's head off the gearbox." } },
      { id: "m1", text: "Slot fits the ½″ hex" },
    ],
    drawing: qaMarks(shown, {}).map((id) => ({ id, text: text(id), name: DIM_LABELS[id] })),
    off: [{ key: "t:taps", name: "Claude Opus 5.6", why: "The screw line checks the same holes." }],
  });
  return <SandboxQa part={part} lines={lines} off={off} />;
}
