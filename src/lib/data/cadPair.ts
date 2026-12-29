import "server-only";
import { asc, desc, inArray } from "drizzle-orm";
import { branchRobotLabel } from "@/config/robotKinds";
import { OLD_FOLDER } from "@/config/robotFolders";
import { db, schema } from "@/db";
import { cachedQuery } from "@/lib/data/cache";
import { listComments, type ReviewComment } from "@/lib/data/cadReview";
import { modelsWithParts } from "@/lib/model/build";
import { tagComments } from "@/lib/reviews/robots";
import { otherOf, twinSystems } from "@/lib/robotPair";

const { robots, systems } = schema;

// The season's Robot A and Robot B on the CAD page (Harel, 2026-12-29): "Once a robot A had been uploaded".
// Until then there's no pair and nothing on the page says so. Database only, never Onshape.
export type CadPair = {
  label: string; // the robot asked about: "Robot A" or "Robot B"
  other: { id: string; label: string; basepart: boolean; final: boolean }; // and which models it has
  systems: { id: string; name: string }[]; // the asked robot's
  twins: Record<string, string>; // its system → the same one on the other robot
};

// `open`: the projects the member may open (lib/projectAccess.ts), null when that's every one. A
// robot closed to them isn't shown through the other.
export async function loadCadPair(robotId: string, open: ReadonlySet<string> | null): Promise<CadPair | null> {
  const rows = await cachedQuery(
    db.select({ id: robots.id, year: robots.year, kind: robots.kind, folder: robots.folder, main: robots.mainAssemblyUrl, basepart: robots.basepartUrl }).from(robots).orderBy(desc(robots.year), asc(robots.name)),
    ["robots"],
  );
  const asked = rows.find((r) => r.id === robotId);
  if (!asked || !branchRobotLabel(asked.kind)) return null;
  const season = rows.filter((r) => r.year === asked.year && branchRobotLabel(r.kind) && r.folder !== OLD_FOLDER);
  if (season.length < 2) return null;
  const sys = await cachedQuery(
    db
      .select({ id: systems.id, robotId: systems.robotId, name: systems.name, assemblyUrl: systems.assemblyUrl, basepartUrl: systems.basepartUrl })
      .from(systems)
      .where(inArray(systems.robotId, season.map((r) => r.id)))
      .orderBy(asc(systems.name)),
    ["systems"],
  );
  const all = season.map((r) => ({ ...r, systems: sys.filter((s) => s.robotId === r.id) }));
  const me = all.find((r) => r.id === robotId);
  const other = me && otherOf(all, me);
  // Each the other's: with several robots in a year, never one that's another's pair.
  if (!me || !other || otherOf(all, other)?.id !== me.id || (open && !open.has(other.id))) return null;
  const a = me.kind === "robot_a" ? me : other;
  if (!a.main && !a.basepart && !a.systems.some((s) => s.assemblyUrl || s.basepartUrl)) return null;
  const uploaded = await modelsWithParts(a.id);
  if (!uploaded.final && !uploaded.basepart) return null;
  const has = a === other ? uploaded : await modelsWithParts(other.id);
  return {
    label: branchRobotLabel(me.kind)!,
    other: { id: other.id, label: branchRobotLabel(other.kind)!, ...has },
    systems: me.systems.map((s) => ({ id: s.id, name: s.name })),
    twins: Object.fromEntries(twinSystems(me.systems, other.systems)),
  };
}

// The other robot's comments, tagged with it and with the system here each belongs beside.
export async function otherComments(pair: CadPair): Promise<ReviewComment[]> {
  return tagComments(await listComments({ robotId: pair.other.id }), pair.other.label, pair);
}
