"use server";

import { addReviewComment, type CommentResult } from "@/app/(app)/review-comments-actions";
import { requireMember } from "@/lib/auth";
import { robotModel } from "@/lib/model/build";
import type { SnipInput } from "@/lib/reviews/comments";
import { toWorld, type LiveLink } from "@/lib/panel/live";
import { isUuid } from "@/lib/uuid";

const point = (x: unknown): x is [number, number, number] => Array.isArray(x) && x.length === 3 && x.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e5);

// A comment written over Onshape's model: a CAD page comment on the part and the point picked, with the faces and edges
// linked to it. In the linked assembly the points are already in the 3D view's frame. In a Part Studio they're in the
// part's own, so they go where the kept 3D model has that part (its first copy). No Onshape calls.
export async function commentHere(input: {
  robotId: string;
  systemId: string | null;
  model: LiveLink["model"];
  body: string;
  part: { key: string; name: string | null } | null;
  version: { id: string; name: string } | null;
  world: unknown; // in the linked assembly, mm
  local: unknown; // in the part, mm
  view: unknown;
  anchors?: { key: string; kind: string; n: number; sig: { c?: unknown }; at: unknown }[]; // checked where they're kept (cleanAnchor)
  snip?: SnipInput | null;
  assignedTo?: string | null;
}): Promise<CommentResult> {
  await requireMember();
  if (!isUuid(input.robotId)) return { error: "Unknown robot." };
  const sent = Array.isArray(input.anchors) ? input.anchors.slice(0, 30) : [];
  let pin = point(input.world) ? input.world : null;
  const ask = (!pin && input.part && point(input.local)) || sent.some((a) => !point(a?.at));
  const places = ask ? ((await robotModel(input.robotId, undefined, input.model))?.placements ?? []) : [];
  const placed = (key: string, local: [number, number, number]) => {
    const copy = places.find((p) => p.k === key);
    return copy ? toWorld(copy.t, local) : null;
  };
  if (!pin && input.part && point(input.local)) pin = placed(input.part.key, input.local);
  // A part the 3D model doesn't have yet keeps its own point: the look finds it once it's there.
  const anchors = sent.map((a) => (point(a?.at) || !point(a?.sig?.c) ? a : { ...a, at: placed(a.key, a.sig.c) ?? a.sig.c }));
  const anchor = anchors.find((a) => a?.key === input.part?.key) ?? null;
  // The main one first, as the CAD page has it.
  const all = anchor ? [anchor, ...anchors.filter((a) => a !== anchor)] : anchors;
  return addReviewComment(input.robotId, input.systemId, input.body, input.part, input.version, input.snip ?? null, pin || input.view || anchor ? { view: input.view ?? null, pin, anchor, anchors: all } : null, input.model, input.assignedTo ?? null);
}
