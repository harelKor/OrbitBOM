import type { Cable, WiringData, WiringLines } from "./types";

// What the server can check of a wiring before it's kept, whatever the sender says it checked. Pure.

// The thinnest wire FRC allows on a breaker, by the breaker's amps.
const THICKEST_AWG: [amps: number, awg: number][] = [
  [40, 12],
  [30, 14],
  [20, 18],
  [15, 20],
  [10, 20],
];
export const awgFor = (amps: number) => THICKEST_AWG.find(([a]) => amps >= a)?.[1] ?? 22;

const twice = <T>(list: T[]) => [...new Set(list.filter((v, i) => list.indexOf(v) !== i))];

// Reasons not to keep it, in plain words; none = it holds together.
export function wiringProblems(data: WiringData, lines: WiringLines): string[] {
  const out: string[] = [];
  const cables = new Map<string, Cable>(data.cables.map((c) => [c.id, c]));
  const say = (what: string, list: (string | number)[]) => list.length && out.push(`${what}: ${list.slice(0, 8).join(", ")}${list.length > 8 ? ` and ${list.length - 8} more` : ""}`);

  say("Two cables with one id", twice(data.cables.map((c) => c.id)));
  say("PDP channel used twice", twice(data.cables.flatMap((c) => (c.ch == null ? [] : [c.ch]))));
  say("PDP channel out of range", data.cables.flatMap((c) => (c.ch != null && (c.ch < 0 || c.ch > 23) ? [c.ch] : [])));
  say("No breaker or wire size", data.cables.filter((c) => c.ch != null && (!c.breaker || !c.awg)).map((c) => c.name));
  say("Wire too thin for its breaker", data.cables.filter((c) => c.breaker && c.awg && c.awg > awgFor(c.breaker)).map((c) => `${c.name} (${c.awg} AWG on ${c.breaker} A)`));
  say("No length", data.cables.filter((c) => !c.pieces.length || c.pieces.some((p) => !(p.mm > 0) || p.cut < p.mm)).map((c) => c.name));

  const listed = data.steps.flatMap((s) => s.c);
  say("In no step", data.cables.filter((c) => !listed.includes(c.id)).map((c) => c.name));
  say("In two steps", twice(listed));
  say("A step names a cable that isn't there", listed.filter((id) => !cables.has(id)));
  say("In another step than it says", data.cables.filter((c) => listed.includes(c.id) && !data.steps[c.step]?.c.includes(c.id)).map((c) => c.name));
  const boxes = new Set(data.boxes.map((b) => b.name));
  say("Two boxes with one name", twice(data.boxes.map((b) => b.name)));
  say("A step names a box that isn't there", data.steps.flatMap((s) => s.boxes ?? []).filter((n) => !boxes.has(n)));
  say("Two steps with one name", twice(data.steps.map((s) => s.t)));

  const drawn = new Set(lines.wires.map((w) => w.c));
  say("Not drawn", data.cables.filter((c) => !drawn.has(c.id)).map((c) => c.name));
  say("Drawn, but no such cable", [...new Set([...lines.wires.map((w) => w.c), ...lines.plugs.map((p) => p.c), ...lines.ties.flatMap((t) => t.c)])].filter((id) => !cables.has(id)));
  const joint = (n: number | undefined) => n == null || (n >= 1 && n <= data.joints.length);
  if (lines.wires.some((w) => !joint(w.j) || !joint(w.r)) || lines.ties.some((t) => !joint(t.r))) out.push("A wire rides on a joint that isn't there");
  if (lines.wires.some((w) => (w.poses ? w.poses.length < 2 || w.poses.some((p) => p.length !== w.poses![0].length || p.length < 2) : (w.pts?.length ?? 0) < 2))) out.push("A wire has no path");
  say("Weighed twice", twice(data.weight.map((w) => w.name)));
  return out;
}
