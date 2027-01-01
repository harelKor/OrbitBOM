"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/db";
import { checkCapability } from "@/lib/mode";
import { applyEachPartChanges } from "@/lib/parts/apply";
import { OnshapeError } from "@/lib/onshape/client";
import { renameInOnshape } from "@/lib/onshape/rename";
import { systemClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// Part naming (plan/part-naming.md, Harel 2026-12-19): the Naming panel's Apply and the Rename in
// Onshape button. Admins in Edit and the CAD Team (draw).

export type NamingResult = { error?: string; message?: string; renamed?: number; failed?: { id: string; name: string; why: string }[]; calls?: number; stopped?: string; others?: { id: string; now: string }[] };

const applySchema = z.object({
  systemId: z.string().uuid(),
  names: z.array(z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(500), from: z.string().max(500).optional() })).max(1000),
});

// Sets the names in one batch (Undo and Recent actions see it as one). Nothing reaches Onshape here:
// the panel then offers Rename in Onshape. `from`: the name the panel was opened on (or last applied): a
// part someone else has renamed since keeps their name and comes back in `others`.
export async function applyNaming(input: unknown): Promise<NamingResult> {
  const { member, error } = await checkCapability("draw");
  if (error !== undefined) return { error };
  const parsed = applySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { systemId, names } = parsed.data;
  const own = names.length ? await db.select({ id: schema.parts.id, displayName: schema.parts.displayName, onshapeName: schema.parts.onshapeName }).from(schema.parts).where(and(eq(schema.parts.systemId, systemId), inArray(schema.parts.id, names.map((n) => n.id)))) : [];
  const byId = new Map(own.map((p) => [p.id, p]));
  if (byId.size !== new Set(names.map((n) => n.id)).size) return { error: "Some parts aren't in this system any more. Close Naming and open it again." };
  const nameNow = (id: string) => ((p) => p.displayName ?? p.onshapeName)(byId.get(id)!);
  const others = names.flatMap(({ id, name, from }) => ((now) => (from !== undefined && now !== null && now !== from && now !== name ? [{ id, now }] : []))(nameNow(id)));
  const kept = new Set(others.map((o) => o.id));
  // A name equal to Onshape's goes back to following Onshape.
  const edits = names
    .filter(({ id }) => !kept.has(id))
    .map(({ id, name }) => ({ id, displayName: name === byId.get(id)!.onshapeName ? null : name, now: byId.get(id)!.displayName }))
    .filter((e) => e.displayName !== e.now)
    .map((e) => ({ id: e.id, changes: { displayName: e.displayName } }));
  const { changed } = await applyEachPartChanges(edits, { memberId: member.id, via: "ui" });
  revalidatePath("/robots", "layout");
  return { message: changed ? `Named ${changed} part${changed === 1 ? "" : "s"}.` : "No names changed.", ...(others.length ? { others } : {}) };
}

// Writes the parts' OrbitParts names to Onshape: 1 call each (src/lib/onshape/rename.ts). The
// buttons send 25 at a time (`renameInChunks`), so other saves on the tab don't wait for a long
// run; `stopped` says the rest can't go (out of calls, not connected).
export async function renamePartsInOnshape(partIds: string[]): Promise<NamingResult> {
  const { member, error } = await checkCapability("draw");
  if (error !== undefined) return { error };
  if (!Array.isArray(partIds) || !partIds.length || partIds.length > 500 || !partIds.every(isUuid)) return { error: "Unknown part." };
  try {
    const result = await renameInOnshape(member.id, partIds);
    if (result.renamed) revalidatePath("/robots", "layout");
    return result;
  } catch (err) {
    if (err instanceof OnshapeError) return { error: err.message };
    throw err;
  }
}

const writtenSchema = z.object({ systemId: z.string().uuid(), names: z.array(z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(500) })).min(1).max(1000) });

// Names the member's own Onshape page has just written (app/onshape/panel/names): kept as `pushed_name`, as
// renameInOnshape does, so the next BOM check pairs the renamed part (sync/merge.ts step 4) instead of seeing one
// removed and one added. Only a name that is the part's: OrbitParts' name for it, or after Put back the BOM's.
export async function namedInOnshape(input: unknown): Promise<{ error?: string; kept?: number }> {
  const { error } = await checkCapability("draw");
  if (error !== undefined) return { error };
  const parsed = writtenSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { systemId, names } = parsed.data;
  if (await systemClosed(systemId)) return { error: "This project isn't open to you." };
  const { parts } = schema;
  let kept = 0;
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: parts.id, displayName: parts.displayName, onshapeName: parts.onshapeName, pushedName: parts.pushedName })
      .from(parts)
      .where(and(eq(parts.systemId, systemId), eq(parts.isManual, false), inArray(parts.id, names.map((n) => n.id))))
      .orderBy(parts.id)
      .for("update");
    const nameOf = new Map(names.map((n) => [n.id, n.name]));
    for (const p of rows) {
      const name = nameOf.get(p.id)!;
      if (name !== p.displayName?.trim() && name !== p.onshapeName?.trim()) continue;
      kept++;
      if (p.pushedName !== name) await tx.update(parts).set({ pushedName: name }).where(eq(parts.id, p.id));
    }
  });
  revalidatePath("/robots", "layout");
  return { kept };
}
