import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { branchRobotLabel } from "@/config/robotKinds";
import { robotScope } from "@/lib/robotScope";

const { robots, systems, parts } = schema;

// Which robot an action is for, read where a server action or MCP tool words its result (Harel,
// 2026-12-16): one small query per action, never per row or in the (app) layout.

// "Robot B · Intake" for a system on Robot A / Robot B, else null.
export async function systemScope(systemId: string): Promise<string | null> {
  const [r] = await db.select({ name: systems.name, kind: robots.kind }).from(systems).innerJoin(robots, eq(robots.id, systems.robotId)).where(eq(systems.id, systemId));
  return r ? robotScope(r.kind, r.name) : null;
}

// "Robot B" for Robot A / Robot B themselves, else null.
export async function robotLabelOf(robotId: string): Promise<string | null> {
  const [r] = await db.select({ kind: robots.kind }).from(robots).where(eq(robots.id, robotId));
  return branchRobotLabel(r?.kind);
}

// Part id → "Robot B" for the parts on Robot A / Robot B (others are left out).
export async function partRobotLabels(partIds: string[]): Promise<Map<string, string>> {
  if (!partIds.length) return new Map();
  const rows = await db
    .select({ id: parts.id, kind: robots.kind })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .innerJoin(robots, eq(robots.id, systems.robotId))
    .where(inArray(parts.id, [...new Set(partIds)]));
  return new Map(rows.flatMap((r) => (branchRobotLabel(r.kind) ? [[r.id, branchRobotLabel(r.kind)!] as const] : [])));
}

// " on Robot B" (or " on Robot A, Robot B") for an MCP summary, "" when none of the robots is.
export const onRobots = (labels: Iterable<string>) => {
  const all = [...new Set(labels)].sort();
  return all.length ? ` on ${all.join(", ")}` : "";
};
