import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { COTS_RELEASED } from "@/config/cots";
import { areaOfMachine } from "@/config/machines";
import { DONE_STATUSES } from "@/config/statuses";
import { fabStage } from "@/lib/fab";
import { leftCounts, nextStep, whatsLeft, type Step } from "@/components/bom/whatsLeft";
import { computeStatus } from "@/lib/status";
import { cached } from "./cache";
import { liveStatusRows } from "./liveStatus";
import { countCotsStatuses, listSystemParts } from "./parts";

const { partGroups, groupMembers } = schema;

// Home's live lines (Harel, 2026-12-30): each from what the side panel and the pages already keep
// in the server's memory, so Home, opened on every visit, costs at most one tiny read.

// Shop Fab on the picked robot: the member's own batches with a part not made yet (as the robot
// dashboard's "You have N" counts them), and its parts released and waiting to be made.
export async function homeFab(robot: { id: string; systems: { id: string }[] }, memberName: string): Promise<{ mine: number; released: number }> {
  const own = new Set(robot.systems.map((s) => s.id));
  const [rows, batches] = await Promise.all([
    liveStatusRows(),
    // part_groups has no change counter (data/cache.ts), so this one is read each time: only the
    // member's own batches, by the robot index.
    db
      .select({ groupId: partGroups.id, machine: partGroups.machine, partId: groupMembers.partId })
      .from(partGroups)
      .innerJoin(groupMembers, eq(groupMembers.groupId, partGroups.id))
      .where(and(eq(partGroups.robotId, robot.id), eq(partGroups.madeBy, memberName))),
  ]);
  const mineRows = rows.filter((r) => own.has(r.systemId ?? ""));
  const statusOf = new Map(mineRows.map((r) => [r.id, r]));
  const open = new Set<string>();
  for (const b of batches) {
    if (areaOfMachine(b.machine)) continue;
    const part = statusOf.get(b.partId);
    if (part && !(DONE_STATUSES as string[]).includes(computeStatus(part))) open.add(b.groupId);
  }
  return { mine: open.size, released: mineRows.filter((r) => fabStage(r) === "ready").length };
}

// Orders: the bought parts released and waiting to be ordered (the Orders page's Released box).
// Counted again only when a part, system or robot changed.
export function homeToOrder(): Promise<number> {
  return cached("home:to-order", ["parts", "systems", "robots"], async () => (await countCotsStatuses()).get(COTS_RELEASED) ?? 0);
}

// BOM, for a member with a system of their own: the next job there, in a few words ("4 to set up"), as
// its page's What's left counts it (Harel, 2026-12-31). Null: nothing left.
const NEXT: Record<Step, string> = { setup: "to set up", name: "to name", draw: "to draw", release: "to release" };
export async function homeOwnSystem(system: { id: string; name: string }, prototype: boolean): Promise<string | null> {
  const counts = leftCounts(whatsLeft(await listSystemParts(system.id), { systemName: system.name, prototype }));
  const next = nextStep(counts);
  return next && `${counts[next]} ${NEXT[next]}`;
}
