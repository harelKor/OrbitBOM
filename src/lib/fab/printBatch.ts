import { and, eq, isNull } from "drizzle-orm";
import { partInfill } from "@/config/printMaterials";
import { db } from "@/db";
import { inIds } from "@/db/ids";
import { groupMembers, partGroups, parts } from "@/db/schema";
import type { PackPart } from "@/lib/print/build";
import { lastQaFails } from "@/lib/qa/qa";
import { madeFrom } from "@/lib/versions/madeFrom";
import { piecesToPrint, printed, sentBack } from "./toMake";

// What a 3D Printing batch asks for, before any shape is read: each part it still has to make, how many, and
// what it's printed in (the plates window, and Claude: plan/print-builds.md).
export type PrintBatch = {
  name: string;
  machine: string | null;
  printer: string | null;
  parts: (Pick<PackPart, "id" | "name" | "quantity" | "material" | "high" | "down"> & Partial<PackPart>)[];
};
export type PackNow = { name: string; machine: string | null; printer: string | null; parts: PackPart[] };

// The packs as they are now, with the parts that have nothing left to print too (quantity 0).
export async function packsNow(groupIds: string[]): Promise<Map<string, PackNow>> {
  if (!groupIds.length) return new Map();
  const [groups, rows] = await Promise.all([
    db.select({ id: partGroups.id, name: partGroups.name, machine: partGroups.machine, printer: partGroups.printer, faces: partGroups.layoutData }).from(partGroups).where(inIds(partGroups.id, groupIds)),
    db
      .select({ groupId: groupMembers.groupId, part: parts })
      .from(groupMembers)
      .innerJoin(parts, eq(parts.id, groupMembers.partId))
      .where(and(inIds(groupMembers.groupId, groupIds), isNull(parts.removedFromCadAt))),
  ]);
  const fails = await lastQaFails(rows.map((r) => r.part.id));
  return new Map(
    groups.map((g) => {
      const list = rows.filter((r) => r.groupId === g.id).map((r) => r.part);
      const amounts = piecesToPrint(g.machine, list, fails);
      return [
        g.id,
        {
          name: g.name,
          machine: g.machine,
          printer: g.printer,
          parts: list.map((p) => ({
            id: p.id,
            name: p.displayName ?? p.onshapeName ?? "Unnamed part",
            quantity: amounts.get(p.id)!,
            made: printed(p, g.machine),
            again: sentBack(p, fails.get(p.id)),
            shape: { file: madeFrom(p, true)?.rev ?? null, sig: p.releasedSnapshot?.studio && p.releasedSnapshot.onshapePartId ? (p.releasedSnapshot.shapeSig ?? null) : p.shapeSig },
            material: p.material,
            high: partInfill(p.geometry?.onshapeMaterial, p.material) === "High",
            down: g.faces?.faces?.[p.id] ?? null,
          })),
        },
      ];
    }),
  );
}

export async function printBatch(groupId: string): Promise<(PackNow & PrintBatch) | null> {
  const pack = (await packsNow([groupId])).get(groupId);
  return pack ? { ...pack, parts: pack.parts.filter((p) => p.quantity > 0) } : null;
}
