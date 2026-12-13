import "server-only";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { isDone } from "@/lib/status";
import { applyPartChanges } from "./apply";
import { CREATED } from "./undo";
import { ONSHAPE_FIELDS } from "./changes";

// Robot A's spares (Harel, 2026-12-13). A part that needs spares (parts.spare_qty) and is in stock
// offers "Fabricate spare?": it makes a spare copy of the part, a manual part (Onshape sync leaves
// it alone) with `spare_of` = the part and the spares as its quantity, and releases it, so it goes
// to the part's own fab (Shop Fab, a factory or a printer, by its Process 1; a COTS part to the
// order pages) and runs through the normal statuses with a SPARE tag. The part itself stays as it is.

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Part = typeof schema.parts.$inferSelect;

// Why this part can't make its spares now, or null when it can. `made`: it already has a copy.
export function spareDenied(part: Part, made: boolean): string | null {
  if (part.spareOf) return "This is a spare already.";
  if (part.spareQty < 1) return "Set how many spares the part needs first.";
  if (!isDone(part)) return "Spares are made once the part itself is in stock.";
  if (made) return "Its spares are already made or on their way.";
  return null;
}

export async function fabricateSpare(partId: string, memberId: string | null): Promise<{ error: string } | { spareId: string; batchId: string }> {
  return db.transaction(async (tx) => {
    const [part] = await tx.select().from(schema.parts).where(eq(schema.parts.id, partId)).for("update");
    if (!part) return { error: "Unknown part." };
    const [copy] = await tx.select({ id: schema.parts.id }).from(schema.parts).where(eq(schema.parts.spareOf, part.id)).limit(1);
    const denied = spareDenied(part, !!copy);
    if (denied) return { error: denied };
    const spareId = await insertSpare(tx, part, memberId);
    // Released like any part: To Fab keeps the state it was released at; one batch with its making.
    const batchId = randomUUID();
    await tx.insert(schema.partHistory).values({ partId: spareId, field: CREATED, oldValue: null, newValue: `Spare of ${part.displayName ?? part.onshapeName ?? "a part"}`, memberId, via: "ui", batchId });
    await applyPartChanges([spareId], { status: "Released" }, { memberId, via: "ui", tx, batchId });
    return { spareId, batchId };
  });
}

// The copy: the part's identity (so To Fab's exports and 3D find its shape), setup and pictures,
// with none of its counts, history, assembly or spares.
async function insertSpare(tx: Tx, p: Part, memberId: string | null): Promise<string> {
  const [row] = await tx
    .insert(schema.parts)
    .values({
      systemId: p.systemId,
      robotId: p.robotId,
      sourceDid: p.sourceDid,
      sourceWid: p.sourceWid,
      sourceEid: p.sourceEid,
      sourceWvm: p.sourceWvm,
      onshapePartId: p.onshapePartId,
      onshapeName: p.onshapeName,
      isManual: true,
      spareOf: p.id,
      displayName: p.displayName,
      partNumber: p.partNumber,
      classification: p.classification,
      description: p.description,
      material: p.material,
      inventoryItemId: p.inventoryItemId,
      quantity: p.spareQty,
      process1: p.process1,
      addedProcesses: p.addedProcesses.map((a) => ({ ...a, done: 0, qaDone: false })),
      priority: p.priority,
      deadline: p.deadline,
      designerName: p.designerName,
      drawingUrl: p.drawingUrl,
      dxfFace: p.dxfFace,
      boxQty: p.boxQty,
      cotsLinks: p.cotsLinks,
      unitPrice: p.unitPrice,
      cotsCategory: p.cotsCategory,
      geometry: p.geometry,
      thumbnailRev: p.thumbnailRev,
      thumbHash: p.thumbHash,
      shapeSig: p.shapeSig,
      versionRowId: p.versionRowId,
      // A manual part: Onshape's values never come back over these.
      overriddenFields: [...ONSHAPE_FIELDS],
      lastModifiedBy: memberId,
    })
    .returning({ id: schema.parts.id });
  return row.id;
}
