// Robot B and Robot A as Onshape branches of the same documents (plan/onshape-branches.md, Harel
// 2026-12-16). A branch is a workspace of the document, and a document's version list holds every
// branch's versions, so whatever asks "the newest version" or "the next number" reads only its own
// branch's. Pure: the version list and workspaces come from docVersions.ts.
import { branchRobotLabel, versionPrefix } from "@/config/robotKinds";

// A workspace of a document and the version it sits on (its branch's newest).
export type DocWorkspace = { id: string; name: string; parent: string | null };
// Where a robot's link reads: its workspace (the branch) and its versions' name prefix.
export type Branch = { wid: string; prefix: string };

// Only Robot A and Robot B are branched; projects and practice robots read the whole list, as before.
export function branchOf(kind: string | null | undefined, link: { wvm: string; wvmid: string } | null | undefined): Branch | null {
  if (!branchRobotLabel(kind) || !link || link.wvm !== "w") return null;
  return { wid: link.wvmid, prefix: versionPrefix(kind) };
}

// Onshape's field names for "the version before" aren't in its docs (a `parents` field shows in
// an example, null): taken as an id, an { id }, or a list of either.
export function idOf(x: unknown): string | null {
  if (typeof x === "string") return x || null;
  if (Array.isArray(x)) return x.length ? idOf(x[0]) : null;
  if (x && typeof x === "object" && "id" in x) return idOf((x as { id: unknown }).id);
  return null;
}

const PREFIXES = [versionPrefix("robot_a"), versionPrefix("robot_b")];

// "single": the document has one workspace, so nothing to split and no prefix yet (Robot B before
// it was branched, or a robot of the default kind that never is).
export type BranchMode = "all" | "single" | "lineage" | "names";

// Is the document split into branches? Unknown (never read) counts as branched, so a list is
// never mixed; naming reads the workspaces first, so it always knows.
export const isBranched = (workspaces: DocWorkspace[] | null | undefined) => !workspaces || workspaces.length > 1;

// A branch's versions: walking back from the version its workspace sits on through each version's
// parent gives the branch and the history it shares with the others (from before the branch was
// made). Without that information, the other robot's "ROBOT A - " / "ROBOT B - " versions are left
// out by name.
export function branchVersions<T extends { id: string; name: string; parent?: string | null }>(
  versions: T[],
  workspaces: DocWorkspace[] | null | undefined,
  branch: Branch | null,
): { versions: T[]; mode: BranchMode } {
  if (!branch) return { versions, mode: "all" };
  if (!isBranched(workspaces)) return { versions, mode: "single" };
  const byId = new Map(versions.map((v) => [v.id, v]));
  const tip = workspaces?.find((w) => w.id === branch.wid)?.parent ?? null;
  if (tip && byId.has(tip) && versions.some((v) => v.parent)) {
    const line = new Set<string>();
    for (let v = byId.get(tip); v && !line.has(v.id); v = v.parent ? byId.get(v.parent) : undefined) line.add(v.id);
    return { versions: versions.filter((v) => line.has(v.id)), mode: "lineage" };
  }
  const others = PREFIXES.filter((p) => p !== branch.prefix);
  return { versions: versions.filter((v) => !others.some((p) => v.name.toUpperCase().startsWith(p))), mode: "names" };
}

// Whether a version of this branch is in another branch's history too: one made before the
// branches split. A version deleted from OrbitParts is hidden by document, so deleting it from one
// robot's tree would take it from the other's as well. Without the lineage, a version with neither
// robot's prefix counts as shared. A version not in the list is in no tree.
export function sharedVersion<T extends { id: string; name: string; parent?: string | null }>(
  versions: T[],
  workspaces: DocWorkspace[] | null | undefined,
  branch: Branch | null,
  vid: string,
): boolean {
  if (!branch || !isBranched(workspaces)) return false;
  const byId = new Map(versions.map((v) => [v.id, v]));
  const own = byId.get(vid);
  if (!own) return false;
  const others = (workspaces ?? []).filter((w) => w.id !== branch.wid);
  if (workspaces && others.length && others.every((w) => w.parent && byId.has(w.parent)) && versions.some((v) => v.parent)) {
    return others.some((w) => {
      const seen = new Set<string>();
      for (let v = byId.get(w.parent!); v && !seen.has(v.id); v = v.parent ? byId.get(v.parent) : undefined) {
        if (v.id === vid) return true;
        seen.add(v.id);
      }
      return false;
    });
  }
  return !PREFIXES.some((p) => own.name.toUpperCase().startsWith(p));
}

// The newest of a list (by Onshape's createdAt).
export function newestOf<T extends { createdAt?: string | null }>(versions: T[]): T | null {
  return versions.reduce<T | null>((a, v) => (!a || (v.createdAt ?? "") > (a.createdAt ?? "") ? v : a), null);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The name of a document's (or a branch's) next version: one more than its highest "V<n>". With a
// robot's prefix only that robot's own versions count, so each is numbered on its own: "ROBOT B -
// V3" (Harel, 2026-12-16).
export function nextVersionName(versions: { name?: string | null }[], prefix = ""): string {
  const re = new RegExp(`^${escape(prefix)}V(\\d+)\\b`, "i");
  const top = versions.reduce((n, v) => Math.max(n, Number(re.exec(v.name ?? "")?.[1] ?? 0)), 0);
  return `${prefix}V${top + 1}`;
}
