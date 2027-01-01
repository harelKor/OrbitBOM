import "server-only";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { db } from "@/db";
import { reviewCommentReplies, reviewComments, systems } from "@/db/schema";
import { freeKeys } from "@/lib/assembly/rekeySteps";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Comments on a system's parts follow them to their new Onshape keys, in the transaction that moves the parts: taking a
// newer version of a Derive gives every part it holds another id (Harel, 2027-01-01). The linked edges go along: they
// are found again by what they look like (anchor.ts).
export async function rekeyComments(tx: Tx, systemId: string, moved: ReadonlyMap<string, string>) {
  if (!moved.size) return;
  const [sys] = await tx.select({ robotId: systems.robotId }).from(systems).where(eq(systems.id, systemId));
  if (!sys) return;
  const free = await freeKeys(tx, sys.robotId, systemId, moved);
  const mine = and(eq(reviewComments.model, "final"), or(eq(reviewComments.systemId, systemId), and(isNull(reviewComments.systemId), eq(reviewComments.robotId, sys.robotId))));
  const rows = await tx
    .select({ id: reviewComments.id, systemId: reviewComments.systemId, partKey: reviewComments.partKey, anchor: reviewComments.anchor, anchors: reviewComments.anchors })
    .from(reviewComments)
    .where(mine)
    .orderBy(reviewComments.id)
    .for("no key update");
  for (const c of rows) {
    const keys = c.systemId ? moved : free;
    const to = (k: string) => keys.get(k) ?? k;
    const next = { partKey: c.partKey && to(c.partKey), anchor: c.anchor && { ...c.anchor, key: to(c.anchor.key) }, anchors: c.anchors && c.anchors.map((a) => ({ ...a, key: to(a.key) })) };
    if (JSON.stringify(next) !== JSON.stringify({ partKey: c.partKey, anchor: c.anchor, anchors: c.anchors })) await tx.update(reviewComments).set(next).where(eq(reviewComments.id, c.id));
  }
  if (!rows.length) return;
  const replies = await tx
    .select({ id: reviewCommentReplies.id, commentId: reviewCommentReplies.commentId, partKey: reviewCommentReplies.partKey })
    .from(reviewCommentReplies)
    .where(and(inArray(reviewCommentReplies.partKey, [...moved.keys()]), inArray(reviewCommentReplies.commentId, rows.map((c) => c.id))));
  const own = new Set(rows.filter((c) => c.systemId).map((c) => c.id));
  for (const r of replies) {
    const now = (own.has(r.commentId) ? moved : free).get(r.partKey!);
    if (now) await tx.update(reviewCommentReplies).set({ partKey: now }).where(eq(reviewCommentReplies.id, r.id));
  }
}
