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
  number: z.number().int().min(1).max(9),
  names: z.array(z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(80) })).max(1000),
  sections: z.array(z.object({ code: z.string().regex(/^\d{2,3}$/), name: z.string().trim().max(80) })).max(200),
});

// Sets the names in one batch (Undo and Recent actions see it as one), the system's digit and the
// sections' names (assembly_subs, which the Assembly page shows). Nothing reaches Onshape here.
export async function applyNaming(input: unknown): Promise<NamingResult> {
  const { member, error } = await checkCapability("draw");
  if (error !== undefined) return { error };
  const parsed = applySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { systemId, number, names, sections } = parsed.data;
  const own = names.length ? await db.select({ id: schema.parts.id, displayName: schema.parts.displayName, onshapeName: schema.parts.onshapeName }).from(schema.parts).where(and(eq(schema.parts.systemId, systemId), inArray(schema.parts.id, names.map((n) => n.id)))) : [];
  const byId = new Map(own.map((p) => [p.id, p]));
  if (byId.size !== new Set(names.map((n) => n.id)).size) return { error: "Some parts aren't in this system any more. Close Naming and open it again." };
  // A name equal to Onshape's goes back to following Onshape.
  const edits = names
    .map(({ id, name }) => ({ id, displayName: name === byId.get(id)!.onshapeName ? null : name, now: byId.get(id)!.displayName }))
    .filter((e) => e.displayName !== e.now)
    .map((e) => ({ id: e.id, changes: { displayName: e.displayName } }));
  const { changed } = await db.transaction(async (tx) => {
    await tx.update(schema.systems).set({ number }).where(eq(schema.systems.id, systemId));
    const codes = sections.map((s) => s.code);
    const named = sections.filter((s) => s.name);
    if (named.length) {
      for (const s of named) {
        await tx.insert(schema.assemblySubs).values({ systemId, code: s.code, name: s.name }).onConflictDoUpdate({ target: [schema.assemblySubs.systemId, schema.assemblySubs.code], set: { name: s.name } });
      }
    }
    const blank = codes.filter((c) => !named.some((s) => s.code === c));
    if (blank.length) await tx.delete(schema.assemblySubs).where(and(eq(schema.assemblySubs.systemId, systemId), inArray(schema.assemblySubs.code, blank)));
    return applyEachPartChanges(edits, { memberId: member.id, via: "ui", tx });
  });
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
