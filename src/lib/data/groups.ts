import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { inIds } from "@/db/ids";
import { gcodePartsOf, partsMovedSince } from "@/lib/fab/staleDb";
import { analyseMissing, type MissingReport } from "@/lib/groups/missing";
import { computeStatus } from "@/lib/status";
import { statusBreakdown, type Breakdown } from "@/lib/stats";

const { partGroups, groupMembers, groupFiles, parts, systems, robots } = schema;

export type GroupMember = { partId: string; title: string; systemName: string; status: string };

export type GroupSummary = typeof partGroups.$inferSelect & {
  robotName: string;
  members: GroupMember[]; // members still on the BOM
  breakdown: Breakdown;
  missing: MissingReport;
  files: { id: string; type: string; filename: string }[];
};

// The Part Groups page (ref §1, §6): each group with its live members, status counts, files and
// the members that no longer match the BOM.
export async function listGroups(): Promise<GroupSummary[]> {
  const groups = await db
    .select({ group: partGroups, robotName: robots.name })
    .from(partGroups)
    .innerJoin(robots, eq(robots.id, partGroups.robotId))
    .orderBy(asc(robots.name), asc(partGroups.name));
  if (!groups.length) return [];
  const ids = groups.map((g) => g.group.id);
  const [memberRows, files] = await Promise.all([
    db
      .select({ groupId: groupMembers.groupId, part: parts, systemName: systems.name })
      .from(groupMembers)
      .innerJoin(parts, eq(parts.id, groupMembers.partId))
      .innerJoin(systems, eq(systems.id, parts.systemId))
      .where(inArray(groupMembers.groupId, ids)),
    db.select().from(groupFiles).where(inArray(groupFiles.groupId, ids)),
  ]);

  // Live parts in the systems that have missing members, for Why? and Recover.
  const missingSystems = [
    ...new Set(memberRows.filter((m) => m.part.removedFromCadAt).map((m) => m.part.systemId!)),
  ];
  const live = missingSystems.length
    ? await db
        .select({ id: parts.id, name: parts.onshapeName, displayName: parts.displayName, systemId: parts.systemId })
        .from(parts)
        .where(and(inArray(parts.systemId, missingSystems), isNull(parts.removedFromCadAt)))
    : [];

  const nameOf = (p: typeof parts.$inferSelect) => p.displayName ?? p.onshapeName ?? "Unnamed part";
  return groups.map(({ group, robotName }) => {
    const rows = memberRows.filter((m) => m.groupId === group.id);
    const present = rows.filter((m) => !m.part.removedFromCadAt);
    return {
      ...group,
      robotName,
      members: present.map((m) => ({
        partId: m.part.id,
        title: m.part.partNumber ? `${m.part.partNumber} ${nameOf(m.part)}` : nameOf(m.part),
        systemName: m.systemName,
        status: computeStatus(m.part),
      })),
      breakdown: statusBreakdown(present.map((m) => m.part)),
      missing: analyseMissing(
        rows.map((m) => ({
          partId: m.part.id,
          name: m.part.onshapeName ?? nameOf(m.part),
          systemId: m.part.systemId!,
          systemName: m.systemName,
          removedFromCadAt: m.part.removedFromCadAt,
        })),
        live.map((p) => ({ id: p.id, name: p.name ?? p.displayName ?? "", systemId: p.systemId! })),
        new Set(rows.map((m) => m.part.id)),
      ),
      files: files.filter((f) => f.groupId === group.id).map(({ id, type, filename }) => ({ id, type, filename })),
    };
  });
}

// Whether a batch's saved layout, or the parts in it, aren't those of its Onshape layout. Worked out in
// the database: `layout_data` can hold thousands of placements. A layout pushed before these were
// kept (2026-12-25) says nothing.
const layoutOff = sql<boolean>`coalesce(${partGroups.layoutData} ->> 'sig' <> ${partGroups.layoutData} -> 'onshape' ->> 'sig', false)
  or coalesce((select array_agg(gm.part_id::text order by gm.part_id::text) from group_members gm join parts gp on gp.id = gm.part_id where gm.group_id = "part_groups"."id" and gp.removed_from_cad_at is null)
    <> (select array_agg(x order by x) from jsonb_array_elements_text(${partGroups.layoutData} -> 'onshape' -> 'parts') x), false)`;

// For the BOM's Group parts bar and To Fab's batches: the robot's groups.
export async function listRobotGroups(robotId: string) {
  const [rows, gcodes] = await Promise.all([
    db
      .select({ id: partGroups.id, name: partGroups.name, color: partGroups.color, machine: partGroups.machine, madeBy: partGroups.madeBy, printer: partGroups.printer, priority: partGroups.priority, onshapeLayoutUrl: sql<string | null>`${partGroups.layoutData} -> 'onshape' ->> 'url'`, onshapeLayoutAt: sql<string | null>`${partGroups.layoutData} -> 'onshape' ->> 'createdAt'`, onshapeLayoutOff: layoutOff, createdAt: partGroups.createdAt })
      .from(partGroups)
      .where(eq(partGroups.robotId, robotId))
      .orderBy(asc(partGroups.name)),
    // A fab batch's G-code file, if it has one.
    db
      .select({ groupId: groupFiles.groupId, id: groupFiles.id, filename: groupFiles.filename, at: groupFiles.uploadedAt, key: groupFiles.r2Key, made: gcodePartsOf })
      .from(groupFiles)
      .innerJoin(partGroups, eq(partGroups.id, groupFiles.groupId))
      .where(and(eq(partGroups.robotId, robotId), eq(groupFiles.type, "gcode"))),
  ]);
  // The parts each file is older than (fab/stale.ts): changed for the shop, sent back by QA, and for
  // G-code the parts that joined or left the batch since (kept with the upload, for that file only).
  const keptFor = (g: (typeof gcodes)[number]) => (g.made?.key === g.key && Array.isArray(g.made.parts) ? g.made.parts : null);
  const moved = await partsMovedSince([...gcodes.map((g) => ({ groupId: g.groupId, since: g.at, kept: keptFor(g) })), ...rows.flatMap((g) => (g.onshapeLayoutAt ? [{ groupId: g.id, since: new Date(g.onshapeLayoutAt) }] : []))]);
  const gcodeOf = new Map(gcodes.map((g) => [g.groupId, { id: g.id, filename: g.filename, olderThan: moved(g.groupId, g.at, keptFor(g)) }]));
  // `onshapeLayoutUrl`: a batch's Onshape layout assembly (src/lib/fab/onshapeLayout.ts), as a
  // link to open it. Only that string is read: `layout_data` can hold thousands of placements.
  // `onshapeLayoutOld`: a part changed for the shop, or the layout or the batch's parts did, since.
  return rows.map(({ onshapeLayoutAt, onshapeLayoutOff, ...g }) => ({ ...g, gcode: gcodeOf.get(g.id) ?? null, onshapeLayoutOld: !!onshapeLayoutAt && (onshapeLayoutOff || moved(g.id, new Date(onshapeLayoutAt)).length > 0) }));
}

// Group badges on BOM parts.
export async function groupsOfParts(partIds: string[]) {
  if (!partIds.length) return new Map<string, { id: string; name: string; color: string | null }[]>();
  const rows = await db
    .select({ partId: groupMembers.partId, id: partGroups.id, name: partGroups.name, color: partGroups.color })
    .from(groupMembers)
    .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
    .where(inIds(groupMembers.partId, partIds));
  const map = new Map<string, { id: string; name: string; color: string | null }[]>();
  for (const { partId, ...g } of rows) map.set(partId, [...(map.get(partId) ?? []), g]);
  return map;
}
