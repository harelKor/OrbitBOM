// The notes and sizes a part's new shape put in doubt (`edits.look`, made by carry.ts): each stays
// marked until someone confirms it or changes it. Pure: the editor, the checklist and the MCP tools
// share it.

import type { DrawingEdits } from "@/db/schema";

type Look = NonNullable<DrawingEdits["look"]>;
const GONE = "gone:";
export const goneId = (id: string) => `${GONE}${id}`;
export const isGone = (id: string) => id.startsWith(GONE);

// What the shop reads on a sheet that still has some: nobody in CAD has said these are right.
export const lookWarning = (e: DrawingEdits): string | undefined => ((n) => (n ? `${n} size${n === 1 ? "" : "s"} not checked, ask CAD` : undefined))(e.look?.length ?? 0);

// One confirmed (or, with no id, all of them).
export function confirmLook(edits: DrawingEdits, id?: string): DrawingEdits {
  const look = id === undefined ? [] : (edits.look ?? []).filter((x) => x.id !== id);
  const { look: _, ...rest } = edits; // eslint-disable-line @typescript-eslint/no-unused-vars -- taken out
  return look.length ? { ...rest, look } : rest;
}

const KEYED = ["text", "arrows", "tips", "points", "tol", "after"] as const;
// Everything a member set on one note or dimension that says something about the part. Where its words
// stand doesn't: dragging a size out of the way isn't checking it.
function own(e: DrawingEdits, id: string) {
  const dim = e.dims?.find((x) => x.id === id);
  const note = e.added?.find((x) => x.id === id);
  // (A note on no point of the part is only its words and where they are.)
  return JSON.stringify([KEYED.map((k) => e[k]?.[id]), dim && { ...dim, off: 0, tx: 0 }, note && { ...note, at: 0, off: 0 }, !!e.hidden?.includes(id)]);
}
// The edits after a member's change: what they just retyped, pointed elsewhere, hid or deleted they have looked at.
export function settled(before: DrawingEdits, after: DrawingEdits): DrawingEdits {
  const look: Look = after.look ?? [];
  const left = look.filter((x) => own(before, x.id) === own(after, x.id));
  if (left.length === look.length) return after;
  return left.length ? { ...after, look: left } : confirmLook(after);
}
