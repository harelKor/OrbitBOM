// "?" on a sentence of a step (plan/assembly-build-map.md, Harel 2027-01-01): a builder says with one press what
// they didn't get, it goes to CAD, and Claude's next session draws that picture again. Pure.
import { shotsOf, type StepGuide, type StepShot } from "./guide";

export const ASK_KINDS = { see: "Can't see it", which: "Which part?", fit: "Doesn't fit", order: "Wrong order" } as const;
export type AskKind = keyof typeof ASK_KINDS;
export const isAskKind = (v: unknown): v is AskKind => typeof v === "string" && Object.hasOwn(ASK_KINDS, v);

// Open ones only, as the page has them. `shot`: the picture's id (the step's own for one without pictures).
export type Ask = { shot: string; kind: AskKind; member: string | null; by: string | null };

// What was asked about one picture: each kind once, the most asked first.
export function askedOf(asks: readonly Ask[] | undefined, shot: string): { kind: AskKind; n: number; by: string[] }[] {
  const out = new Map<AskKind, { kind: AskKind; n: number; by: string[] }>();
  for (const a of asks ?? []) {
    if (a.shot !== shot) continue;
    const e = out.get(a.kind) ?? { kind: a.kind, n: 0, by: [] };
    e.n++;
    if (a.by) e.by.push(a.by);
    out.set(a.kind, e);
  }
  return [...out.values()].sort((x, y) => y.n - x.n);
}

// The pictures a step had that it has no more, or that show or say something else now: what was asked about
// them is answered. A still drawn again is the same picture.
type Holder = { id: string; camera: StepShot["camera"]; imageKey: string | null; guide?: StepGuide | null };
const shown = ({ text, camera, moves, cut, clear, hidden, labels, turn }: StepShot) => JSON.stringify([text, camera, moves, cut, clear, hidden, labels, !!turn]);
export function changedShots(was: Holder, now: Holder): string[] {
  const next = new Map(shotsOf(now).map((s) => [s.id, shown(s)]));
  return shotsOf(was).flatMap((s) => (next.get(s.id) === shown(s) ? [] : [s.id]));
}
