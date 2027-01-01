import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { loadSystemReview } from "@/lib/data/cadReview";
import { parseOnshapeUrl } from "@/lib/onshape/url";
import { branchOf, newestOf } from "@/lib/versions/branches";
import { keptDocVersions } from "@/lib/versions/docVersions";
import { versionLabel } from "@/lib/versions/label";

// Where a comment set To check or Done was fixed, when nobody said (Harel, 2027-01-01): after the newest Onshape
// version we know of, "V12 +". The kept version list only, never a call; null when there is none.
export async function fixedNow(c: { robotId: string; systemId: string | null; model: "final" | "basepart" }): Promise<{ id: null; name: string } | null> {
  const [owner] = c.systemId
    ? await db.select({ url: schema.systems.assemblyUrl, base: schema.systems.basepartUrl, kind: schema.robots.kind }).from(schema.systems).innerJoin(schema.robots, eq(schema.robots.id, schema.systems.robotId)).where(eq(schema.systems.id, c.systemId))
    : await db.select({ url: schema.robots.mainAssemblyUrl, base: schema.robots.basepartUrl, kind: schema.robots.kind }).from(schema.robots).where(eq(schema.robots.id, c.robotId));
  const url = c.model === "basepart" ? owner?.base : owner?.url;
  const ref = url ? parseOnshapeUrl(url) : null;
  // A system's design may be in another document than its assembly (a Manufacture document).
  const did = c.systemId && c.model === "final" ? ((await loadSystemReview(c.systemId, { changes: false }))?.treeDid ?? ref?.did) : ref?.did;
  if (!did || !owner) return null;
  // Robot A / Robot B: the newest on its own branch.
  const newest = newestOf((await keptDocVersions(did, ref && did === ref.did ? branchOf(owner.kind, ref) : null))?.versions ?? []);
  return newest?.name ? { id: null, name: `${newest.name} +` } : null;
}

// Ticked in a commit: the BOM version just made.
export async function fixedAtVersion(versionId: string): Promise<{ id: null; name: string } | null> {
  const [v] = await db.select({ seq: schema.systemVersions.seq, onshapeRef: schema.systemVersions.onshapeRef }).from(schema.systemVersions).where(eq(schema.systemVersions.id, versionId));
  return v ? { id: null, name: versionLabel(v) } : null;
}
