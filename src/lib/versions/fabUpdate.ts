import "server-only";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { lockBatches } from "@/lib/fab/batchTimes";
import { afterResponse } from "@/lib/later";
import { applyEachPartChanges } from "@/lib/parts/apply";
import { planQaFail } from "@/lib/qa/fail";
import { areaOf, hasProgress, statusQuantity } from "@/lib/status";
import { piecesMade } from "./oldPieces";
import { lockRelease, madeBefore, type FabUpdateVia } from "./release";
import { shapeChanged } from "./shapeChanged";

const { parts, partGroups, groupMembers } = schema;

export type PiecesAnswer = "good" | "again";
export const isPiecesAnswer = (x: unknown): x is PiecesAnswer => x === "good" || x === "again";

// "Update in Shop Fab": the part's fab lock moves to its latest committed state. When its shape
// changed and pieces are cut already, only with an answer about them (Harel, 2026-12-25): "good"
// keeps the count, "again" makes every piece again from the first process. Without one, `ask` says
// how many there are and nothing changes. Null: the part is gone.
export async function updateFab(partId: string, memberId: string, opts: { via?: FabUpdateVia; pieces?: PiecesAnswer } = {}): Promise<{ ask?: number } | null> {
  const done = await moveLock(partId, memberId, opts);
  // Its drawing follows the new lock from what's kept, with no Onshape call (Harel, 2026-12-31): once
  // the answer has gone out, and never holding up or failing the update (drawing/heal.ts redrawAtLock).
  if (done && done.ask === undefined)
    await afterResponse(() =>
      import("@/lib/drawing/heal")
        .then(({ redrawAtLock }) => redrawAtLock(partId, memberId))
        .catch((err) => console.error("Drawing not redrawn at its new lock", partId, err)),
    );
  return done;
}

function moveLock(partId: string, memberId: string, { via = "bom", pieces }: { via?: FabUpdateVia; pieces?: PiecesAnswer }): Promise<{ ask?: number } | null> {
  return db.transaction(async (tx) => {
    await lockBatches(tx, [partId]); // before the part, as every part edit does
    const read = async () => (await tx.select().from(parts).where(eq(parts.id, partId)).for("update"))[0];
    const part = await read();
    if (!part) return null;
    const made = shapeChanged(part.releasedSnapshot?.shapeSig, part.shapeSig) ? piecesMade(part) : 0;
    if (made && !pieces) return { ask: made };
    if (made && pieces === "again") {
      await applyEachPartChanges([{ id: partId, changes: {} }], { memberId, via: "ui", tx, plan: (row) => planQaFail(row, "Reproduction", statusQuantity(row), "") });
      const again = await read();
      // A factory's or printer's part goes there again in a new pack, as after a failed QA.
      if (areaOf(part) || areaOf(again)) {
        const packs = tx.select({ id: partGroups.id }).from(partGroups).where(isNotNull(partGroups.machine));
        await tx.delete(groupMembers).where(and(eq(groupMembers.partId, partId), inArray(groupMembers.groupId, packs)));
      }
      // Sent to be made again, it took its latest state; one already on its way there didn't.
      if (again.releasedSnapshot?.shapeSig === again.shapeSig && again.releasedRowId === again.versionRowId) return {};
      await lockRelease(tx, again, { memberId, status: again.designState ?? "Released", via });
      return {};
    }
    // Finished, and CAD wants more: back to Released with the pieces made still counted. The amount
    // alone would leave it In Stock with the rest never made. (Counts still there do it by themselves.)
    const before = madeBefore(part, true);
    if (before && !hasProgress(part)) {
      await applyEachPartChanges([{ id: partId, changes: { status: "Released" } }], { memberId, via: "ui", tx, stillGood: via });
      return {};
    }
    await lockRelease(tx, part, { memberId, status: part.designState ?? "Released", via, madeBefore: before });
    return {};
  });
}
