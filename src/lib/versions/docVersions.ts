import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { OnshapeClient } from "@/lib/onshape/client";
import type { OnshapeVersion } from "@/lib/reviews/tree";
import { branchVersions, idOf, isBranched, type Branch, type DocWorkspace } from "./branches";

export { nextVersionName } from "./branches";

const { onshapeCache } = schema;

// A document's Onshape versions, kept for the CAD Review version tree. Read in the one call a
// system that follows versions makes on every check anyway, or with the tree's Refresh (1 call):
// the tree page itself never calls Onshape.
// Robot A / Robot B (plan/onshape-branches.md): a branched robot's read also keeps the document's
// workspaces (the version each branch sits on), read again only when the version list changed,
// so the list can be split per branch with no call on the normal path.
export const docVersionsKey = (did: string) => `doc-versions:${did}`;

type Raw = { id: string; name?: string; createdAt?: string; description?: string; creator?: { name?: string }; parent?: unknown; parents?: unknown };
type RawWorkspace = { id: string; name?: string; parent?: unknown; parents?: unknown };
type Payload = { versions: OnshapeVersion[]; workspaces?: DocWorkspace[]; workspacesSig?: string };
export type KeptVersions = { versions: OnshapeVersion[]; all: OnshapeVersion[]; workspaces: DocWorkspace[] | null; at: Date };
// A branch's versions and the prefix its next version gets: none while the document isn't split.
export type BranchList = { versions: OnshapeVersion[]; prefix: string };

const normalise = (list: Raw[]): OnshapeVersion[] =>
  list
    .filter((v) => v.id && v.createdAt)
    .map((v) => ({ id: v.id, name: v.name ?? "", createdAt: v.createdAt!, creator: v.creator?.name ?? null, description: v.description || null, parent: idOf(v.parent ?? v.parents) }));

// What the workspaces were read against: a new or deleted version can move a branch's tip.
const sigOf = (versions: { id: string }[]) => versions.map((v) => v.id).sort().join(",");

async function readPayload(did: string): Promise<{ payload: Payload; at: Date } | null> {
  const [row] = await db.select({ payload: onshapeCache.payload, at: onshapeCache.fetchedAt }).from(onshapeCache).where(eq(onshapeCache.key, docVersionsKey(did)));
  return row ? { payload: row.payload as Payload, at: row.at } : null;
}

async function writePayload(did: string, payload: Payload) {
  await db
    .insert(onshapeCache)
    .values({ key: docVersionsKey(did), payload })
    .onConflictDoUpdate({ target: onshapeCache.key, set: { payload, fetchedAt: new Date() } });
}

export async function keepDocVersions(did: string, list: Raw[], workspaces?: { list: DocWorkspace[]; sig: string }) {
  const versions = normalise(list);
  const old = workspaces ? null : (await readPayload(did))?.payload;
  await writePayload(did, { versions, ...(workspaces ? { workspaces: workspaces.list, workspacesSig: workspaces.sig } : old?.workspaces ? { workspaces: old.workspaces, workspacesSig: old.workspacesSig } : {}) });
  return versions;
}

// The document's versions (1 call), kept for the tree.
export async function readDocVersions(client: OnshapeClient, did: string): Promise<OnshapeVersion[]> {
  return (await readBranchVersions(client, did, null)).versions;
}

// With a branch (Robot A / Robot B), also the document's workspaces when the list moved since they
// were last read (1 more call). Returns the branch's versions only, and its name prefix once the
// document really is split.
export async function readBranchVersions(client: OnshapeClient, did: string, branch: Branch | null): Promise<BranchList> {
  const list = await client.json<Raw[]>(`documents/d/${did}/versions`);
  let workspaces: { list: DocWorkspace[]; sig: string } | undefined;
  let kept: DocWorkspace[] | null = null;
  if (branch) {
    const sig = sigOf(list);
    const old = (await readPayload(did))?.payload;
    if (old?.workspaces && old.workspacesSig === sig) kept = old.workspaces;
    else {
      const raw = await client.json<RawWorkspace[]>(`documents/d/${did}/workspaces`);
      workspaces = { list: raw.filter((w) => w.id).map((w) => ({ id: w.id, name: w.name ?? "", parent: idOf(w.parent ?? w.parents) })), sig };
    }
  }
  const versions = await keepDocVersions(did, list, workspaces);
  if (!branch) return { versions, prefix: "" };
  const known = workspaces?.list ?? kept;
  const split = branchVersions(versions, known, branch);
  // How the branch was told apart, to check on the server log that Onshape gives the lineage.
  console.log(`onshape branches did=${did} wid=${branch.wid} by=${split.mode} versions=${split.versions.length}/${versions.length}`);
  return { versions: split.versions, prefix: isBranched(known) ? branch.prefix : "" };
}

// The kept list (no call): `versions` is the branch's when one is given, `all` the whole document's.
export async function keptDocVersions(did: string, branch: Branch | null = null): Promise<(KeptVersions & { prefix: string }) | null> {
  const row = await readPayload(did);
  if (!row) return null;
  const all = row.payload.versions;
  const workspaces = row.payload.workspaces ?? null;
  return { versions: branchVersions(all, workspaces, branch).versions, all, workspaces, at: row.at, prefix: branch && workspaces && isBranched(workspaces) ? branch.prefix : "" };
}

// A version this app just made in Onshape joins the kept list from Onshape's answer, so the
// tree shows it without reading the list again. `wid`: the workspace it was made from, which now
// sits on it (that branch's newest), so the kept workspaces stay right without a read.
export async function addKeptVersion(did: string, v: Raw, wid?: string) {
  const old = (await readPayload(did))?.payload;
  const kept = old?.versions ?? [];
  const ws = old?.workspaces;
  const tip = wid ? (ws?.find((w) => w.id === wid)?.parent ?? null) : null;
  const made = normalise([{ ...v, createdAt: v.createdAt ?? new Date().toISOString() }])[0];
  const versions = [...kept.filter((k) => k.id !== v.id), { ...made, parent: made.parent ?? tip }];
  const workspaces = ws && wid ? ws.map((w) => (w.id === wid ? { ...w, parent: v.id } : w)) : ws;
  // The workspaces were right for the old list; with this version and its tip moved, they are for the new one.
  const fresh = ws && old?.workspacesSig === sigOf(kept);
  await writePayload(did, { versions, ...(workspaces ? { workspaces, workspacesSig: fresh ? sigOf(versions) : old?.workspacesSig } : {}) });
}
