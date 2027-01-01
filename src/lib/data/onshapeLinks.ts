import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { OLD_FOLDER } from "@/config/robotFolders";
import { branchRobotLabel, versionPrefix } from "@/config/robotKinds";
import { newestCadVersionsOf } from "@/lib/onshape/insert";
import { parseOnshapeUrl } from "@/lib/onshape/url";
import type { KnownSource, LinksAnswer, SentLink } from "@/lib/panel/links";

const { onshapeLinks, robots, systems } = schema;

// What each Onshape document takes from others, kept as the extension reads it from the open document
// (lib/panel/links.ts), so who uses a system's geometry is known without asking Onshape.

// One workspace's whole list, in place of the one kept: only what changed is written.
export async function saveLinks(memberId: string, ws: { did: string; wid: string; docName: string }, links: SentLink[]): Promise<void> {
  const rows = links.map((l) => ({
    did: ws.did,
    wid: ws.wid,
    eid: l.eid,
    featureId: l.featureId,
    docName: ws.docName,
    tabName: l.tab,
    featureName: l.name,
    kind: l.kind,
    sourceDid: l.did,
    sourceEid: l.srcEid,
    sourceVersionId: l.vid,
    sourceVersionName: l.version,
    parts: l.parts,
  }));
  const keyOf = (r: { eid: string; featureId: string }) => `${r.eid} ${r.featureId}`;
  const wordOf = (r: (typeof rows)[number]) => JSON.stringify([r.docName, r.tabName, r.featureName, r.kind, r.sourceDid, r.sourceEid, r.sourceVersionId, r.sourceVersionName, r.parts]);
  const same = async (exec: Pick<typeof db, "select">) => {
    const old = new Map((await exec.select().from(onshapeLinks).where(eq(onshapeLinks.wid, ws.wid))).map((r) => [keyOf(r), wordOf(r)]));
    return old.size === rows.length && rows.every((r) => old.get(keyOf(r)) === wordOf(r));
  };
  if (await same(db)) return;
  await db.transaction(async (tx) => {
    await tx.delete(onshapeLinks).where(eq(onshapeLinks.wid, ws.wid));
    // Two members may have the document open: the other's list, a moment older, is the same rows.
    if (rows.length) await tx.insert(onshapeLinks).values(rows.map((r) => ({ ...r, seenBy: memberId }))).onConflictDoNothing();
  });
}

type Linked = KnownSource & { robotId: string; robot: string; kind: string | null; old: boolean; year: number };

// Every Final and Basepart linked in OrbitParts, a system's and a whole robot's.
async function linkedDocs(): Promise<Linked[]> {
  const robot = { robotId: robots.id, robot: robots.name, kind: robots.kind, folder: robots.folder, year: robots.year };
  const [ofSystems, ofRobots] = await Promise.all([
    db.select({ ...robot, systemId: systems.id, system: systems.name, final: systems.assemblyUrl, base: systems.basepartUrl }).from(systems).innerJoin(robots, eq(robots.id, systems.robotId)),
    db.select({ ...robot, final: robots.mainAssemblyUrl, base: robots.basepartUrl }).from(robots),
  ]);
  return [...ofSystems, ...ofRobots.map((r) => ({ ...r, systemId: null, system: r.robot }))].flatMap((r) =>
    (["final", "basepart"] as const).flatMap((model) => {
      const at = parseOnshapeUrl((model === "final" ? r.final : r.base) ?? "");
      if (!at?.eid || at.wvm !== "w") return [];
      return [{ did: at.did, wid: at.wvmid, eid: at.eid, systemId: r.systemId, system: r.system, model, newest: null, robotId: r.robotId, robot: r.robot, kind: r.kind, old: r.folder === OLD_FOLDER, year: r.year }];
    }),
  );
}

const sourceOf = (l: Linked): KnownSource => ({ did: l.did, wid: l.wid, eid: l.eid, systemId: l.systemId, system: l.system, model: l.model, newest: l.newest });

// Who takes from this document, whose the document is, and its robot's other documents. `open`: the projects the
// member may open (null: every one).
export async function linksAnswer(ws: { did: string; wid: string }, can: boolean, open: ReadonlySet<string> | null): Promise<LinksAnswer> {
  const [all, rows, edgeRows] = await Promise.all([
    linkedDocs(),
    db.select().from(onshapeLinks).where(and(eq(onshapeLinks.sourceDid, ws.did), ne(onshapeLinks.did, ws.did))),
    db.selectDistinct({ did: onshapeLinks.did, wid: onshapeLinks.wid, name: onshapeLinks.docName, source: onshapeLinks.sourceDid }).from(onshapeLinks).where(eq(onshapeLinks.kind, "derive")),
  ]);
  const shown = all.filter((l) => !open || open.has(l.robotId));
  // Robot A and Robot B are branches of one document: the open workspace says whose it is.
  const score = (l: Linked) => (l.wid === ws.wid ? 1_000_000 : 0) + (l.old ? 0 : 100_000) + (l.systemId ? 10_000 : 0) + (l.model === "final" ? 5_000 : 0) + l.year;
  const me = shown.filter((l) => l.did === ws.did).sort((a, b) => score(b) - score(a))[0];
  const mine = me ? shown.filter((l) => l.robotId === me.robotId) : [];
  if (me) {
    const newest = await newestCadVersionsOf({ robotId: me.robotId }, "final");
    for (const l of mine) {
      const v = l.model === "final" && l.systemId ? newest.get(l.systemId) : undefined;
      if (v) l.newest = { vid: v.versionId, name: v.label };
    }
  }
  const wids = new Map(mine.map((l) => [l.did, l.wid]));
  // A circle is looked for on this robot's own branches: the other robot's documents are others, though the same by id.
  const edges = edgeRows.filter((e) => e.did !== e.source && (!wids.has(e.did) || wids.get(e.did) === e.wid)).map((e) => ({ from: e.did, to: e.source }));
  const label = (l: Linked) => (l.model === "basepart" ? `${l.system} Basepart` : l.system);
  return {
    here: me ? { robotId: me.robotId, robot: branchRobotLabel(me.kind) ?? me.robot, systemId: me.systemId, system: me.system, model: me.model, prefix: branchRobotLabel(me.kind) ? versionPrefix(me.kind) : "" } : null,
    can,
    sources: mine.filter((l) => l.did !== ws.did).map(sourceOf),
    usedBy: rows.flatMap((r) => {
      const of = all.filter((l) => l.did === r.did);
      const by = of.find((l) => l.wid === r.wid) ?? of[0];
      if (open && !(by && open.has(by.robotId))) return []; // a document OrbitParts can't place isn't named to them
      return [{ did: r.did, wid: r.wid, name: by ? label(by) : r.docName, robot: by && by.robotId !== me?.robotId ? (branchRobotLabel(by.kind) ?? by.robot) : null, tab: r.tabName, feature: r.featureName, kind: r.kind, srcEid: r.sourceEid, vid: r.sourceVersionId, version: r.sourceVersionName, parts: r.parts }];
    }),
    edges: can ? edges : [], // only whoever can take something needs the chain
    names: !can ? {} : { ...Object.fromEntries(edgeRows.map((e) => [e.did, e.name])), ...Object.fromEntries(mine.map((l) => [l.did, label(l)])) },
  };
}
