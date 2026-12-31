import "server-only";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { areaOfMachine, packsByMaterial } from "@/config/machines";
import { RELEASED_LATER } from "@/config/statuses";
import { db, schema } from "@/db";
import type { PackFile, PackSent } from "@/db/schema";
import { statusChangeDenied } from "@/lib/mode";
import { applyPartChanges } from "@/lib/parts/apply";
import { lastQaFails } from "@/lib/qa/qa";
import { computeStatus, statusMachine, type StatusInput } from "@/lib/status";
import { versionLabel } from "@/lib/versions/label";
import { packView, recordZip, sentWith, settled, stampOf, toSend, withCame, type PackView, type PartAt, type PartNow } from "./packSent";

// What a factory pack was sent with, saved on it (`part_groups.sent`; rules in packSent.ts).

const { groupMembers, partGroups, partVersions, parts, systemVersions } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Result = { error?: string };

export const isFactoryPack = (machine: string | null) => !!machine && areaOfMachine(machine) === "factory";

function partAt(part: StatusInput & { removedFromCadAt: Date | null }, machine: string | null): PartAt {
  const status = computeStatus(part);
  if (status === "Not Started") return "out";
  if (statusMachine(part) !== machine) return "back";
  // One CAD took off the BOM before it went isn't sent any more.
  return status === "Released" || status === RELEASED_LATER ? (part.removedFromCadAt ? "out" : "waits") : status === "In Factory" ? "there" : "back";
}

async function lockPack(tx: Tx, groupId: string) {
  const [pack] = await tx.select().from(partGroups).where(eq(partGroups.id, groupId)).for("update");
  if (!pack || !isFactoryPack(pack.machine)) return null;
  const members = (await tx.select({ part: parts }).from(groupMembers).innerJoin(parts, eq(parts.id, groupMembers.partId)).where(eq(groupMembers.groupId, groupId)).orderBy(asc(parts.id))).map((m) => m.part);
  const places = new Map(members.map((p) => [p.id, partAt(p, pack.machine)]));
  return { pack, members, at: (id: string): PartAt => places.get(id) ?? "out" };
}

// The zip that was just made. `built`: every part the pack had when it was started: one that a page load
// packed meanwhile isn't in the zip, so it leaves for the next pack.
export async function savePackZip(groupId: string, files: Omit<PackFile, "at">[], built: string[]): Promise<void> {
  await db.transaction(async (tx) => {
    const locked = await lockPack(tx, groupId);
    if (!locked) return;
    const now = new Date().toISOString();
    await tx.update(partGroups).set({ sent: recordZip(locked.pack.sent, files.map((f) => ({ ...f, at: now })), now, locked.at) }).where(eq(partGroups.id, groupId));
    const late = packsByMaterial(locked.pack.machine!) ? locked.members.map((p) => p.id).filter((id) => locked.at(id) === "waits" && !built.includes(id)) : [];
    if (late.length) await tx.delete(groupMembers).where(and(eq(groupMembers.groupId, groupId), inArray(groupMembers.partId, late)));
  });
}

// "Sent to Zivudim? Yes": the zip's files are what the factory has, and its parts still waiting go In
// Factory. `zipAt`: the zip the member answered for.
export async function sendPack(groupId: string, zipAt: string, memberId: string): Promise<Result> {
  const rows = await db.select({ part: parts, machine: partGroups.machine }).from(groupMembers).innerJoin(parts, eq(parts.id, groupMembers.partId)).innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId)).where(eq(groupMembers.groupId, groupId));
  const asked = rows.filter((r) => partAt(r.part, r.machine) === "waits").map((r) => r.part.id);
  const denied = asked.length ? await statusChangeDenied(asked, { status: "In Factory" }) : null;
  if (denied) return { error: denied };
  return db.transaction(async (tx): Promise<Result> => {
    const locked = await lockPack(tx, groupId);
    if (!locked) return { error: "That pack was deleted." };
    const zip = toSend(locked.pack.sent, locked.at);
    if (!zip) return {}; // somebody answered already, or set the parts In Factory
    if (zip.at !== zipAt) return { error: "This pack was downloaded again since. Look at it again." };
    await tx.update(partGroups).set({ sent: sentWith(locked.pack.sent, zip.files, new Date().toISOString()) }).where(eq(partGroups.id, groupId));
    const ids = zip.files.map((f) => f.partId).filter((id) => locked.at(id) === "waits");
    if (ids.length) await applyPartChanges(ids, { status: "In Factory" }, { memberId, via: "ui", tx });
    return {};
  });
}

// "What came?": `more` of each part. The ones all here go to Ready for QA; the rest stay In Factory.
export async function takeDelivery(groupId: string, stamp: string, more: Map<string, number>, memberId: string): Promise<Result> {
  const denied = more.size ? await statusChangeDenied([...more.keys()], { status: "Ready for QA" }) : null;
  if (denied) return { error: denied };
  return db.transaction(async (tx): Promise<Result> => {
    const locked = await lockPack(tx, groupId);
    if (!locked) return { error: "That pack was deleted." };
    const sent = settled(locked.pack.sent, locked.at);
    if (!sent?.sent || stampOf(sent) !== stamp) return { error: "Someone just changed this pack. Look at it again." };
    const there = new Map([...more].filter(([id]) => locked.at(id) === "there"));
    const next = withCame(sent, there);
    await tx.update(partGroups).set({ sent: next.sent }).where(eq(partGroups.id, groupId));
    if (next.full.length) await applyPartChanges(next.full, { status: "Ready for QA" }, { memberId, via: "ui", tx });
    return {};
  });
}

// The pack's zip still to be answered for, asked right after its download.
export async function packAsk(groupId: string): Promise<PackView["ask"]> {
  return (await packViews([groupId])).get(groupId)?.ask ?? null;
}

// What each factory pack was sent with, against its parts as they are now.
export async function packViews(groupIds: string[]): Promise<Map<string, PackView>> {
  const out = new Map<string, PackView>();
  const packs = groupIds.length ? await db.select({ id: partGroups.id, machine: partGroups.machine, sent: partGroups.sent }).from(partGroups).where(and(inArray(partGroups.id, groupIds), isNotNull(partGroups.sent))) : [];
  if (!packs.length) return out;
  const filesOf = (s: PackSent | null) => [...(s?.sent?.files ?? []), ...(s?.zip?.files ?? [])];
  const ids = [...new Set(packs.flatMap((p) => filesOf(p.sent).map((f) => f.partId)))];
  const read = (which: string[]) =>
    db
      .select({ part: parts, seq: systemVersions.seq, onshapeRef: systemVersions.onshapeRef })
      .from(parts)
      .leftJoin(partVersions, eq(partVersions.id, parts.versionRowId))
      .leftJoin(systemVersions, eq(systemVersions.id, partVersions.versionId))
      .where(inArray(parts.id, which));
  const [rows, members, fails] = await Promise.all([
    ids.length ? read(ids) : [],
    db.select({ groupId: groupMembers.groupId, partId: groupMembers.partId }).from(groupMembers).where(inArray(groupMembers.groupId, packs.map((p) => p.id))),
    lastQaFails(ids),
  ]);
  // A spare copy never updates: its shape is judged by the part it's a spare of.
  const spareOf = [...new Set(rows.flatMap((r) => r.part.spareOf ?? []))];
  const real = new Map((spareOf.length ? await read(spareOf) : []).map((r) => [r.part.id, r]));
  const known = new Map(rows.map((r) => [r.part.id, r]));
  const inPack = new Set(members.map((m) => `${m.groupId}|${m.partId}`));
  for (const pack of packs) {
    const now = new Map<string, PartNow>();
    for (const { partId } of filesOf(pack.sent)) {
      const own = known.get(partId);
      if (!own) continue;
      const shape = (own.part.spareOf && real.get(own.part.spareOf)) || own;
      now.set(partId, {
        at: inPack.has(`${pack.id}|${partId}`) ? partAt(own.part, pack.machine) : "out",
        failedAt: fails.get(partId)?.at ?? null,
        gone: !!(own.part.removedFromCadAt || own.part.dismissedAt),
        quantity: own.part.quantity,
        shapeSig: shape.part.shapeSig,
        version: shape.onshapeRef || shape.seq !== null ? versionLabel({ seq: shape.seq, onshapeRef: shape.onshapeRef }) : null,
      });
    }
    const view = packView(pack.sent, now);
    if (view) out.set(pack.id, view);
  }
  return out;
}
