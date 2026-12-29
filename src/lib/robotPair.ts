import { isTwinLink } from "@/lib/parts/twins";

// A season's Robot A and Robot B, for the Inventory page's "Both robots" (Harel, 2026-12-24).
type PairSystem = { id: string; name: string; assemblyUrl: string | null; total: number };
type PairRobot = { id: string; name: string; year: number; kind: string; folder: string | null; locked?: boolean; systems: PairSystem[] };

export type RobotPair = {
  ids: string[]; // Robot B, then Robot A when there is one
  // Robot B's systems Robot A doesn't have yet: B is made first, and A needs the same material, so
  // until A has them they count twice (Harel, 2026-12-24).
  standIns: string[];
};

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const isBranchKind = (kind: string) => kind === "robot_a" || kind === "robot_b";

// The season's other robot: Robot A for its Robot B and the other way round, the one linked to branches of
// the same documents when a year has several. Projects, practice robots and the Old folder have none.
type Season = { id: string; year: number; kind: string; folder: string | null; systems: { assemblyUrl: string | null }[] };
export function otherOf<R extends Season>(robots: R[], me: R): R | null {
  if (me.folder === "old" || !isBranchKind(me.kind)) return null;
  const could = robots.filter((r) => isBranchKind(r.kind) && r.kind !== me.kind && r.year === me.year && r.folder !== "old");
  return could.find((r) => r.systems.some((s) => me.systems.some((t) => isTwinLink(s.assemblyUrl, t.assemblyUrl)))) ?? could[0] ?? null;
}

// Each of one robot's systems and the same one on the other robot: linked to a branch of the same document,
// else of the same name. One each.
type Twin = { id: string; name: string; assemblyUrl: string | null; basepartUrl?: string | null };
export function twinSystems(mine: Twin[], theirs: Twin[]): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  const match = (same: (a: Twin, b: Twin) => boolean) => {
    for (const a of mine) {
      const b = out.has(a.id) ? undefined : theirs.find((t) => !used.has(t.id) && same(a, t));
      if (!b) continue;
      out.set(a.id, b.id);
      used.add(b.id);
    }
  };
  match((a, b) => isTwinLink(a.assemblyUrl, b.assemblyUrl) || isTwinLink(a.basepartUrl ?? null, b.basepartUrl ?? null));
  match((a, b) => norm(a.name) === norm(b.name));
  return out;
}

// The pair a robot belongs to, or null: projects and practice robots have none, an old season's
// isn't planned any more, and a robot closed to this member isn't shown through the other.
export function pairOf(robots: PairRobot[], robotId: string): RobotPair | null {
  const me = robots.find((r) => r.id === robotId);
  if (!me || me.folder === "old" || !isBranchKind(me.kind)) return null;
  const other = otherOf(robots, me);
  if (other?.locked) return null;
  const [a, b] = me.kind === "robot_a" ? [me, other] : [other, me];
  if (!b) return null;
  // A system of Robot A's that's still empty stands for nothing yet.
  const has = (s: PairSystem) => a?.systems.some((t) => t.total > 0 && (isTwinLink(s.assemblyUrl, t.assemblyUrl) || norm(s.name) === norm(t.name)));
  return { ids: a ? [b.id, a.id] : [b.id], standIns: b.systems.filter((s) => s.total > 0 && !has(s)).map((s) => s.id) };
}
