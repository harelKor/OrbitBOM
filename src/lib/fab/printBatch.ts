import { and, eq, isNull } from "drizzle-orm";
import { partInfill } from "@/config/printMaterials";
import { db } from "@/db";
import { groupMembers, partGroups, parts } from "@/db/schema";
import { lastQaFails } from "@/lib/qa/qa";
import { piecesToPrint } from "./toMake";

// What a 3D Printing batch asks for, before any shape is read: each part it still has to make, how many, and
// what it's printed in (the plates window, and Claude later: plan/print-builds.md).
export type PrintBatch = {
  name: string;
  machine: string | null;
  printer: string | null;
  parts: { id: string; name: string; quantity: number; material: string | null; high: boolean; down: [number, number, number] | null }[];
};

export async function printBatch(groupId: string): Promise<PrintBatch | null> {
  const [group] = await db.select({ name: partGroups.name, machine: partGroups.machine, printer: partGroups.printer, saved: partGroups.layoutData }).from(partGroups).where(eq(partGroups.id, groupId));
  if (!group) return null;
  const rows = await db
    .select({ part: parts })
    .from(groupMembers)
    .innerJoin(parts, eq(parts.id, groupMembers.partId))
    .where(and(eq(groupMembers.groupId, groupId), isNull(parts.removedFromCadAt)));
  const list = rows.map((r) => r.part);
  const amounts = piecesToPrint(group.machine, list, await lastQaFails(list.map((p) => p.id)));
  return {
    name: group.name,
    machine: group.machine,
    printer: group.printer,
    parts: rows
      .filter((r) => amounts.get(r.part.id)! > 0)
      .map(({ part: p }) => ({
        id: p.id,
        name: p.displayName ?? p.onshapeName ?? "Unnamed part",
        quantity: amounts.get(p.id)!,
        material: p.material,
        high: partInfill(p.geometry?.onshapeMaterial, p.material) === "High",
        down: group.saved?.faces?.[p.id] ?? null,
      })),
  };
}
