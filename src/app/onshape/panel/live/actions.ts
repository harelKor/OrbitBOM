"use server";

import { addReviewComment, type CommentResult } from "@/app/(app)/review-comments-actions";
import { requireMember } from "@/lib/auth";
import { robotModel } from "@/lib/model/build";
import { toWorld, type LiveLink } from "@/lib/panel/live";
import { isUuid } from "@/lib/uuid";

const point = (x: unknown): x is [number, number, number] => Array.isArray(x) && x.length === 3 && x.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e5);

// "Comment here" in the extension's strip: a CAD page comment on the part and the point picked in Onshape. In the
// linked assembly the point is already in the 3D view's frame. In a Part Studio it's in the part's own, so it goes
// where the kept 3D model has that part (its first copy). No Onshape calls.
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
}): Promise<CommentResult> {
  await requireMember();
  if (!isUuid(input.robotId)) return { error: "Unknown robot." };
  let pin = point(input.world) ? input.world : null;
  if (!pin && input.part && point(input.local)) {
    const copy = (await robotModel(input.robotId))?.placements.find((p) => p.k === input.part!.key);
    if (copy) pin = toWorld(copy.t, input.local);
  }
  return addReviewComment(input.robotId, input.systemId, input.body, input.part, input.version, null, pin ? { view: input.view ?? null, pin } : null, input.model);
}
