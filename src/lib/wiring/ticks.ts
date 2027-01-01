import type { Cable, WiringData } from "./types";

// What is done on the robot. A tick belongs to a cable as it is now: its key holds what the cable is made of,
// so a new wiring keeps the ticks of cables that didn't change, and a changed cable starts unticked. Pure.

// Short and the same in every browser and on the server (FNV-1a, 32 bits): only tells two versions of one
// cable apart.
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

// Not its step, its place in the list or its measured length: none of those change the cable in the hand.
export const cableKey = (c: Cable) => `c:${c.id}:${hash(JSON.stringify([c.kind, c.ch, c.awg, c.breaker, c.bus, c.volts, c.pieces.map((p) => [p.from, p.to, p.pole, p.cut])]))}`;
export const boxKey = (name: string) => `b:${name}`;

// What a step's Done ticks: its boxes and cables, or the step itself when it has neither (the ties, the tests).
export function stepKeys(data: Pick<WiringData, "steps" | "cables">, i: number): string[] {
  const s = data.steps[i];
  const of = new Map(data.cables.map((c) => [c.id, c]));
  const own = [...(s.boxes ?? []).map(boxKey), ...s.c.flatMap((id) => (of.has(id) ? [cableKey(of.get(id)!)] : []))];
  return own.length ? own : [`s:${s.t}`];
}

export type Progress = { done: number; of: number };
export const countDone = (keys: string[], ticked: ReadonlySet<string>): Progress => ({ done: keys.filter((k) => ticked.has(k)).length, of: keys.length });
export const allKeys = (data: Pick<WiringData, "steps" | "cables">) => [...new Set(data.steps.flatMap((_, i) => stepKeys(data, i)))];
// The first step with something left, or null when the robot is wired.
export function nextStep(data: Pick<WiringData, "steps" | "cables">, ticked: ReadonlySet<string>): number | null {
  const i = data.steps.findIndex((_, n) => stepKeys(data, n).some((k) => !ticked.has(k)));
  return i < 0 ? null : i;
}
