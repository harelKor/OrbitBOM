// Robot A's letter bump (plan/part-naming.md §3, Harel 2026-12-19). Robot B is made first; Robot A
// is a branch of the same Onshape documents, so its parts keep B's codes. Once B's copy of a part
// is made, Robot A's part moves to the next letter (01A → 01B), changed shape or not (Harel,
// 2026-12-21: "all the named parts should get B instead of A"; until then only changed shapes).
import { baseOf, formatCode, laterLetter, nextLetter, parseCode, swapCode } from "./code";

export type BumpPart = {
  id: string;
  name: string | null; // its name as shown (OrbitParts' name, else Onshape's)
  shapeSig: string | null;
  made: boolean; // some of it is made (Robot B's side)
  bumpDeclinedSig?: string | null; // a member rejected the bump for this shape (declinedKey)
};

// What a rejected bump is kept under: the part's shape, so a new shape asks again.
export const declinedKey = (shapeSig: string | null) => shapeSig ?? "-";

// The new name for Robot A's part, or null. `b`: Robot B's parts (same season).
export function letterBump(a: BumpPart, b: BumpPart[]): string | null {
  const code = parseCode(a.name);
  if (!code || !code.letter || a.bumpDeclinedSig === declinedKey(a.shapeSig)) return null;
  const base = baseOf(code);
  const twins = b.filter((p) => {
    const c = parseCode(p.name);
    return c && baseOf(c) === base;
  });
  const made = twins.filter((p) => p.made);
  if (!made.length) return null;
  const bLatest = made.map((p) => parseCode(p.name)!.letter).reduce(laterLetter, "");
  // A already moved past B's letter: nothing to do.
  if (laterLetter(code.letter, bLatest) === code.letter && code.letter !== bLatest) return null;
  const latest = twins.map((p) => parseCode(p.name)!.letter).reduce(laterLetter, code.letter);
  // Words beside the code stay (Harel, 2026-12-19).
  return swapCode(a.name, formatCode({ ...code, letter: nextLetter(latest) }));
}
