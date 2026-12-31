import "server-only";
import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { statusBreakdown, type Breakdown } from "@/lib/stats";
import { isUuid } from "@/lib/uuid";
import { cachedQuery } from "./cache";
import { liveStatusRows } from "./liveStatus";
import { robotNotOld } from "@/lib/robotFolders";

const { robots, systems } = schema;

// Live BOM rows only: parts removed from CAD are kept but don't count.
async function statusRows(systemIds: string[]) {
  const want = new Set(systemIds);
  return (await liveStatusRows()).filter((r) => r.systemId && want.has(r.systemId));
}

export type RobotSummary = typeof robots.$inferSelect & { breakdown: Breakdown };

export async function listRobots(): Promise<RobotSummary[]> {
  const [all, allSystems] = await Promise.all([
    db.select().from(robots).orderBy(desc(robots.year), asc(robots.name)),
    db.select({ id: systems.id, robotId: systems.robotId }).from(systems).where(isNull(systems.retired)),
  ]);
  const rows = await statusRows(allSystems.map((s) => s.id));
  const robotOf = new Map(allSystems.map((s) => [s.id, s.robotId]));
  return all.map((robot) => ({
    ...robot,
    breakdown: statusBreakdown(rows.filter((r) => robotOf.get(r.systemId!) === robot.id)),
  }));
}

export async function getRobot(robotId: string) {
  if (!isUuid(robotId)) return null;
  // The robot, its systems and their parts' statuses in one parallel round.
  const [[robot], robotSystems, live] = await Promise.all([
    db.select().from(robots).where(eq(robots.id, robotId)).limit(1),
    db.select().from(systems).where(eq(systems.robotId, robotId)).orderBy(asc(systems.name)),
    liveStatusRows(),
  ]);
  const own = new Set(robotSystems.map((s) => s.id));
  const rows = live.filter((r) => r.systemId && own.has(r.systemId));
  if (!robot) return null;
  return {
    robot,
    // Without its retired prototypes' parts, which nobody is finishing.
    breakdown: statusBreakdown(rows.filter((r) => !robotSystems.find((s) => s.id === r.systemId)!.retired)),
    systems: robotSystems.map((system) => ({
      ...system,
      breakdown: statusBreakdown(rows.filter((r) => r.systemId === system.id)),
    })),
  };
}

export async function getSystem(robotId: string, systemId: string) {
  if (!isUuid(robotId) || !isUuid(systemId)) return null;
  const [[row], rows] = await Promise.all([
    db
      .select({ system: systems, robot: robots })
      .from(systems)
      .innerJoin(robots, eq(robots.id, systems.robotId))
      .where(and(eq(systems.id, systemId), eq(systems.robotId, robotId)))
      .limit(1),
    statusRows([systemId]),
  ]);
  if (!row) return null;
  return { ...row, breakdown: statusBreakdown(rows) };
}

// A Prototypes project's retired prototypes, for views that leave them out.
export async function retiredSystems(robotId: string): Promise<Set<string>> {
  const rows = await cachedQuery(db.select({ id: systems.id }).from(systems).where(and(eq(systems.robotId, robotId), isNotNull(systems.retired))), ["systems"]);
  return new Set(rows.map((r) => r.id));
}

// Robot → systems for pickers such as Inventory's "To BOM". Archived robots and retired prototypes are left out.
export async function listBomTargets() {
  const rows = await db
    .select({ robotId: robots.id, robotName: robots.name, systemId: systems.id, systemName: systems.name })
    .from(robots)
    .innerJoin(systems, eq(systems.robotId, robots.id))
    .where(and(robotNotOld, isNull(systems.retired)))
    .orderBy(desc(robots.year), asc(robots.name), asc(systems.name));
  const out: { id: string; name: string; systems: { id: string; name: string }[] }[] = [];
  for (const r of rows) {
    let robot = out.find((x) => x.id === r.robotId);
    if (!robot) out.push((robot = { id: r.robotId, name: r.robotName, systems: [] }));
    robot.systems.push({ id: r.systemId, name: r.systemName });
  }
  return out;
}

// Whether the robot or one of its systems has a Basepart linked (Harel, 2026-11-12): the CAD page's
// Basepart | Final toggle.
export async function basepartLinked(robotId: string): Promise<boolean> {
  if (!isUuid(robotId)) return false;
  const [[robot], [system]] = await Promise.all([
    db.select({ url: robots.basepartUrl }).from(robots).where(eq(robots.id, robotId)),
    db.select({ id: systems.id }).from(systems).where(and(eq(systems.robotId, robotId), isNotNull(systems.basepartUrl))).limit(1),
  ]);
  return !!robot?.url || !!system;
}
