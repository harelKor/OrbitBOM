// Robot A's letter bump (plan/part-naming.md §3, Harel 2026-12-19). Robot B is made first; Robot A
// is a branch of the same Onshape documents, so its parts keep B's codes. A Robot A part whose
// shape differs from B's copy that was already made should move to the next letter (01A → 01B).
import { baseOf, formatCode, laterLetter, nextLetter, parseCode, swapCode } from "./code";

export type BumpPart = {
  id: string;
  name: string | null; // its name as shown (OrbitParts' name, else Onshape's)
  shapeSig: string | null;
  made: boolean; // some of it is made (Robot B's side)
  bumpDeclinedSig?: string | null; // a member rejected the bump for this shape
};

// The new name for Robot A's part, or null. `b`: Robot B's parts (same season).
export function letterBump(a: BumpPart, b: BumpPart[]): string | null {
  const code = parseCode(a.name);
  if (!code || !code.letter || !a.shapeSig || a.bumpDeclinedSig === a.shapeSig) return null;
  const base = baseOf(code);
  const twins = b.filter((p) => {
    const c = parseCode(p.name);
    return c && baseOf(c) === base;
  });
  const made = twins.filter((p) => p.made && p.shapeSig);
  // Unknown shapes are never compared; a twin with the same shape means A is that part.
  if (!made.length || made.some((p) => p.shapeSig === a.shapeSig)) return null;
  const bLatest = made.map((p) => parseCode(p.name)!.letter).reduce(laterLetter, "");
  // A already moved past B's letter: nothing to do.
  if (laterLetter(code.letter, bLatest) === code.letter && code.letter !== bLatest) return null;
  const latest = twins.map((p) => parseCode(p.name)!.letter).reduce(laterLetter, code.letter);
  // Words beside the code stay (Harel, 2026-12-19).
  return swapCode(a.name, formatCode({ ...code, letter: nextLetter(latest) }));
}
