// The CAD page's Robot A | Robot B (Harel, 2026-12-29): a season's two robots are branches of the same CAD
// documents, so once Robot A was uploaded the page switches between them in place and its comments
// list holds both robots', each tagged with its own. Pure: the pair is read in lib/data/cadPair.ts.
import { hashWithLink } from "./versionLink";
import type { ModelKind } from "@/db/schema";

// A comment's robot. `away`: the other robot's, not the one on screen; `system` is then the system here
// that its own is the twin of (null: on the whole robot, or on a system this robot doesn't have).
export type CommentRobot = { label: string; away: boolean; system: { id: string; name: string } | null };

type Commented = { systemId: string | null; systemName: string | null; robot?: CommentRobot };
type Sys = { id: string; name: string };

// `twins`: this robot's system → the other robot's.
export function tagComments<C extends Commented>(comments: C[], label: string, other?: { systems: Sys[]; twins: Record<string, string> }): C[] {
  const here = new Map(other?.systems.flatMap((s) => (other.twins[s.id] ? [[other.twins[s.id], { id: s.id, name: s.name }] as const] : [])));
  return comments.map((c) => ({ ...c, robot: { label, away: !!other, system: (c.systemId && here.get(c.systemId)) || null } }));
}

// The section of the list a comment is in: the other robot's comment stands with the same system here.
// `here`: a system of this robot's, which can be isolated.
export function sectionOf(c: Commented): { id: string | null; name: string | null; here: boolean } {
  if (!c.robot?.away) return { id: c.systemId, name: c.systemName, here: !!c.systemId };
  return c.robot.system ? { ...c.robot.system, here: true } : { id: c.systemId, name: c.systemName, here: false };
}

// The other robot's CAD page at the same place. The hash keeps the 3D view (camera, hidden, isolated,
// section) but not a version being looked at: each robot has its own versions.
export function robotHref(robotId: string, at: { systemId?: string | null; model: ModelKind; hash?: string }): string {
  const q = new URLSearchParams({ ...(at.systemId ? { system: at.systemId } : {}), ...(at.model === "basepart" ? { model: "basepart" } : {}) }).toString();
  return `/robots/${robotId}/cad-review${q ? `?${q}` : ""}${at.hash ? hashWithLink(null, at.hash) : ""}`;
}
