import "server-only";
import { createHash } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { COTS_IN_STOCK, getCotsStatus, ORDER_STATUSES } from "@/config/cots";
import { OLD_FOLDER } from "@/config/robotFolders";
import { branchRobotLabel } from "@/config/robotKinds";
import { DEFAULT_STATUS, getStatus, statusText } from "@/config/statuses";
import { orderAmount } from "@/lib/cots";
import { listComments, type ReviewComment } from "@/lib/data/cadReview";
import { listRobotParts, type BomPart } from "@/lib/data/parts";
import { fabPlace } from "@/lib/fab";
import { robotModel } from "@/lib/model/build";
import { parseOnshapeUrl, type OnshapeRef } from "@/lib/onshape/url";
import { linkedAt } from "@/lib/panel/linked";
import { pickRobotOf, toLocal, type Live, type LiveComment, type LiveLink, type LiveRow } from "@/lib/panel/live";
import { getMember } from "@/lib/auth";
import { getMode } from "@/lib/mode";
import { canApprove, canTick } from "@/lib/reviews/comments";
import { statusOf } from "@/lib/reviews/status";
import { isBought, orderStatus } from "@/lib/status";
import { keptDocVersions } from "@/lib/versions/docVersions";
import { piecesMade } from "@/lib/versions/oldPieces";

const { parts, robots, systems } = schema;

// What OrbitParts knows about the tab open in Onshape, for the extension's strip (plan/onshape-extension.md):
// its parts' BOM rows, by the Part Studios they come from, and the robot's open comments. Our own database and
// the kept 3D model only, never Onshape.

// The system or robot this tab is linked to, as the panel's first page finds it. `isOpen`: projects the member may see.
async function linkOf(ref: OnshapeRef, isOpen: (robotId: string) => boolean): Promise<LiveLink | null> {
  const [systemRows, robotRows, kept] = await Promise.all([
    db
      .select({ id: systems.id, robotId: systems.robotId, kind: robots.kind, final: systems.assemblyUrl, base: systems.basepartUrl, studio: systems.basepartStudioUrl })
      .from(systems)
      .innerJoin(robots, eq(robots.id, systems.robotId)),
    db.select({ id: robots.id, kind: robots.kind, final: robots.mainAssemblyUrl, base: robots.basepartUrl, studio: robots.basepartStudioUrl }).from(robots),
    ref.wvm === "v" ? keptDocVersions(ref.did) : Promise.resolve(null),
  ]);
  const s = systemRows.filter((r) => isOpen(r.robotId));
  const r = robotRows.filter((x) => isOpen(x.id));
  const final = linkedAt(s, (x) => [x.final], (x) => x.kind, ref, kept).hit;
  if (final) return { robotId: final.robotId, systemId: final.id, model: "final" };
  const bases = linkedAt(s, (x) => [x.base, x.studio], (x) => x.kind, ref, kept);
  const base = bases.hit ?? bases.other;
  if (base) return { robotId: base.robotId, systemId: base.id, model: "basepart" };
  const main = linkedAt(r, (x) => [x.final], (x) => x.kind, ref, kept).hit;
  if (main) return { robotId: main.id, systemId: null, model: "final" };
  const robotBases = linkedAt(r, (x) => [x.base, x.studio], (x) => x.kind, ref, kept);
  const robotBase = robotBases.hit ?? robotBases.other;
  return robotBase ? { robotId: robotBase.id, systemId: null, model: "basepart" } : null;
}

// The robot an unlinked tab's Part Studios belong to.
async function robotOf(ref: OnshapeRef, studios: ReadonlySet<string>, isOpen: (robotId: string) => boolean): Promise<string | null> {
  const dids = [...new Set([...studios].map((s) => s.split(":")[0]))];
  if (!dids.length) return null;
  const rows = await db
    .selectDistinct({ robotId: systems.robotId, did: parts.sourceDid, eid: parts.sourceEid, wid: parts.sourceWid, folder: robots.folder, year: robots.year, url: systems.assemblyUrl })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .innerJoin(robots, eq(robots.id, systems.robotId))
    .where(and(inArray(parts.sourceDid, dids), isNull(parts.removedFromCadAt)));
  return pickRobotOf(
    rows
      .filter((r) => isOpen(r.robotId) && studios.has(`${r.did}:${r.eid}`))
      .map((r) => {
        const asm = r.url ? parseOnshapeUrl(r.url) : null;
        return { robotId: r.robotId, old: r.folder === OLD_FOLDER, year: r.year, here: asm?.did === ref.did && asm.wvmid === ref.wvmid, sameWorkspace: r.wid === ref.wvmid };
      }),
  );
}

const ORDERING = ORDER_STATUSES.filter((s) => s !== COTS_IN_STOCK) as string[];

function busyOf(p: BomPart): LiveRow["busy"] {
  if (isBought(p)) {
    const n = ORDERING.includes(orderStatus(p)) ? orderAmount(p) : 0;
    return n > 0 ? { kind: "ordered", where: null, n } : null;
  }
  const made = piecesMade(p);
  const place = fabPlace(p);
  if (place) return { kind: "making", where: place, n: made };
  return made ? { kind: "made", where: null, n: made } : null;
}

const rowOf = (p: BomPart, robotId: string): LiveRow => ({
  id: p.id,
  systemId: p.systemId,
  systemName: p.systemName,
  name: p.displayName || p.onshapeName || p.partNumber || "Unnamed part",
  onshapeName: p.onshapeName,
  number: p.partNumber,
  status: statusText(p.status),
  color: p.status === DEFAULT_STATUS ? null : (getStatus(p.status)?.color ?? getCotsStatus(p.status)?.color ?? null),
  quantity: p.quantity,
  made: piecesMade(p),
  material: p.material,
  thumbUrl: p.thumbUrl,
  href: `/robots/${robotId}/systems/${p.systemId}#part-${p.id}`,
  busy: busyOf(p),
});

// Each comment's point in its part's own frame: its face's middle, or its pin taken back through the part's place
// in the kept 3D model. With several copies and no face there's no telling which one it was on: the pin alone.
async function placed(robotId: string, list: ReviewComment[]): Promise<LiveComment[]> {
  const ask = list.some((c) => c.partKey && c.pin && !c.anchor);
  const model = ask ? await robotModel(robotId) : null;
  return list.map((c) => {
    const copies = c.partKey && c.pin && !c.anchor ? (model?.placements.filter((p) => p.k === c.partKey) ?? []) : [];
    return {
      id: c.id,
      body: c.body,
      author: c.author,
      authorId: c.authorId,
      avatar: c.authorAvatar,
      ai: !!c.ai,
      at: c.createdAt,
      state: c.state,
      color: statusOf(c.state).color,
      partKey: c.partKey,
      partName: c.partName,
      systemId: c.systemId,
      systemName: c.systemName,
      model: c.model,
      replies: c.replies.length,
      thread: c.replies.map((r) => ({ id: r.id, author: r.author, avatar: r.authorAvatar, ai: !!r.ai, at: r.createdAt, body: r.body })),
      anchors: c.anchors ?? (c.anchor ? [c.anchor] : []),
      pose: c.view?.pose ?? null,
      snip: c.snip && { url: c.snip.url, w: c.snip.w, h: c.snip.h, strokes: c.snip.strokes },
      assignedTo: c.assignedTo,
      fixedIn: c.fixedIn,
      world: c.pin,
      local: c.anchor && c.anchor.key === c.partKey ? c.anchor.sig.c : copies.length === 1 ? toLocal(copies[0].t, c.pin!) : null,
    };
  });
}

// `studios`: the Part Studios the tab's parts come from ("document:tab"). `open`: the projects the member may open
// (null: every one).
export async function panelLive(ref: OnshapeRef, studios: string[], open: ReadonlySet<string> | null): Promise<Live> {
  const isOpen = (id: string) => !open || open.has(id);
  const here = new Set(studios);
  const link = await linkOf(ref, isOpen);
  const robotId = link?.robotId ?? (await robotOf(ref, here, isOpen));
  if (!robotId) return { me: null, link: null, robot: null, systemName: null, rows: {}, comments: [], word: "" };
  const [member, mode, list, all, [robot], [system]] = await Promise.all([
    getMember(),
    getMode(),
    listRobotParts(robotId),
    listComments({ robotId }),
    db.select({ id: robots.id, name: robots.name, kind: robots.kind }).from(robots).where(eq(robots.id, robotId)),
    link?.systemId ? db.select({ name: systems.name }).from(systems).where(eq(systems.id, link.systemId)) : Promise.resolve([]),
  ]);
  const studioOf = (key: string) => key.slice(0, key.indexOf(":", key.indexOf(":") + 1));
  const rows: Live["rows"] = {};
  for (const p of list) if (p.modelKey && here.has(studioOf(p.modelKey))) (rows[p.modelKey] ??= []).push(rowOf(p, robotId));
  // The tab's own comments (a whole robot's assembly has everybody's), and any on a part that's here.
  const mine = (c: ReviewComment) => !!link && c.model === link.model && (!link.systemId || c.systemId === link.systemId);
  const comments = await placed(robotId, all.filter((c) => c.state !== "done" && (mine(c) || (!!c.partKey && here.has(studioOf(c.partKey))))));
  const me = member && { id: member.id, isMentor: member.isMentor, team: canTick(mode, member), approver: canApprove(mode, member) };
  const out = { me, link, robot: robot ? { id: robot.id, name: robot.name, label: branchRobotLabel(robot.kind) } : null, systemName: system?.name ?? null, rows, comments };
  // Picture links are signed again each time: they don't make it a new answer.
  const word = createHash("sha1").update(JSON.stringify(out, (k, v) => (k === "thumbUrl" || k === "url" ? undefined : v))).digest("base64url").slice(0, 16);
  return { ...out, word };
}
