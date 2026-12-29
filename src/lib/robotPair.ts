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

// The pair a robot belongs to, or null: projects and practice robots have none, an old season's
// isn't planned any more, and a robot closed to this member isn't shown through the other.
export function pairOf(robots: PairRobot[], robotId: string): RobotPair | null {
  const me = robots.find((r) => r.id === robotId);
  if (!me || me.folder === "old" || (me.kind !== "robot_a" && me.kind !== "robot_b")) return null;
  const other = robots.find((r) => r.kind === (me.kind === "robot_a" ? "robot_b" : "robot_a") && r.year === me.year && r.folder !== "old");
  if (other?.locked) return null;
  const [a, b] = me.kind === "robot_a" ? [me, other] : [other, me];
  if (!b) return null;
  // A system of Robot A's that's still empty stands for nothing yet.
  const has = (s: PairSystem) => a?.systems.some((t) => t.total > 0 && (isTwinLink(s.assemblyUrl, t.assemblyUrl) || norm(s.name) === norm(t.name)));
  return { ids: a ? [b.id, a.id] : [b.id], standIns: b.systems.filter((s) => s.total > 0 && !has(s)).map((s) => s.id) };
}

// Each of one robot's systems with the same one on the other of its pair: linked to the same Onshape
// document on another branch, else by name. Each is used once.
type NamedSystem = Pick<PairSystem, "id" | "name" | "assemblyUrl">;
export function twinSystems(mine: readonly NamedSystem[], theirs: readonly NamedSystem[]): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  for (const same of [(a: NamedSystem, b: NamedSystem) => isTwinLink(a.assemblyUrl, b.assemblyUrl), (a: NamedSystem, b: NamedSystem) => norm(a.name) === norm(b.name)])
    for (const s of mine) {
      const t = out.has(s.id) ? undefined : theirs.find((x) => !used.has(x.id) && same(s, x));
      if (!t) continue;
      out.set(s.id, t.id);
      used.add(t.id);
    }
  return out;
}
