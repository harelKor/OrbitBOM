"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/db";
import { checkCapability } from "@/lib/mode";
import { applyEachPartChanges } from "@/lib/parts/apply";
import { OnshapeError } from "@/lib/onshape/client";
import { renameInOnshape } from "@/lib/onshape/rename";
import { isUuid } from "@/lib/uuid";

// Part naming (plan/part-naming.md, Harel 2026-12-19): the Naming panel's Apply and the Rename in
// Onshape button. Admins in Edit and the CAD Team (draw).

export type NamingResult = { error?: string; message?: string; renamed?: number; failed?: { id: string; name: string; why: string }[]; calls?: number };

const applySchema = z.object({
  systemId: z.string().uuid(),
  names: z.array(z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(80) })).max(1000),
});

// Sets the names in one batch (Undo and Recent actions see it as one). Nothing reaches Onshape here:
// the panel then offers Rename in Onshape.
export async function applyNaming(input: unknown): Promise<NamingResult> {
  const { member, error } = await checkCapability("draw");
  if (error !== undefined) return { error };
  const parsed = applySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { systemId, names } = parsed.data;
  const own = names.length ? await db.select({ id: schema.parts.id, displayName: schema.parts.displayName, onshapeName: schema.parts.onshapeName }).from(schema.parts).where(and(eq(schema.parts.systemId, systemId), inArray(schema.parts.id, names.map((n) => n.id)))) : [];
  const byId = new Map(own.map((p) => [p.id, p]));
  if (byId.size !== new Set(names.map((n) => n.id)).size) return { error: "Some parts aren't in this system any more. Close Naming and open it again." };
  // A name equal to Onshape's goes back to following Onshape.
  const edits = names
    .map(({ id, name }) => ({ id, displayName: name === byId.get(id)!.onshapeName ? null : name, now: byId.get(id)!.displayName }))
    .filter((e) => e.displayName !== e.now)
    .map((e) => ({ id: e.id, changes: { displayName: e.displayName } }));
  const { changed } = await applyEachPartChanges(edits, { memberId: member.id, via: "ui" });
  revalidatePath("/robots", "layout");
  return { message: changed ? `Named ${changed} part${changed === 1 ? "" : "s"}.` : "No names changed." };
}

// Writes the parts' OrbitParts names to Onshape: 1 call each (src/lib/onshape/rename.ts).
export async function renamePartsInOnshape(partIds: string[]): Promise<NamingResult> {
  const { member, error } = await checkCapability("draw");
  if (error !== undefined) return { error };
  if (!Array.isArray(partIds) || !partIds.length || partIds.length > 500 || !partIds.every(isUuid)) return { error: "Unknown part." };
  try {
    const result = await renameInOnshape(member.id, partIds);
    revalidatePath("/robots", "layout");
    const message = result.renamed ? `Renamed ${result.renamed} in Onshape. The BOM shows it after the next Update BOM.` : undefined;
    return { ...result, message, ...(result.failed.length && !result.renamed ? { error: result.failed[0].why } : {}) };
  } catch (err) {
    if (err instanceof OnshapeError) return { error: err.message };
    throw err;
  }
}
