import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema } from "@/db";
import type { PartSnapshot, VersionChange } from "@/db/schema";
import { planPartUpdate, ONSHAPE_FIELDS, type PartChanges } from "@/lib/parts/changes";
import { keptAmounts } from "@/lib/parts/keptAmounts";
import { VersionError } from "./commit";
import { versionLabel } from "./label";
import { sameState } from "./snapshot";

const { members, parts, partHistory, partVersions, systems, systemVersions } = schema;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = Tx | typeof db;

export type Row = { id: string; partId: string; versionId: string; seq: number; change: string; snapshot: PartSnapshot };

const rowColumns = { id: partVersions.id, partId: partVersions.partId, versionId: partVersions.versionId, seq: systemVersions.seq, change: partVersions.change, snapshot: partVersions.snapshot };

// Every committed part state of a system, oldest version first.
async function rowsOf(x: Exec, systemId: string): Promise<Row[]> {
  const rows = await x
    .select(rowColumns)
    .from(partVersions)
    .innerJoin(systemVersions, eq(systemVersions.id, partVersions.versionId))
    .where(and(eq(systemVersions.systemId, systemId), eq(systemVersions.state, "committed")));
  return rows.map((r) => ({ ...r, seq: r.seq ?? 0 })).sort((a, b) => a.seq - b.seq);
}

// The parts held behind the latest version (plan/system-versioning.md §6): after a Revert, a
// part whose committed state differs from its newest one. Part id → its newest state. Checks
// leave these parts alone, so a Revert sticks until the part is updated.
export async function heldParts(x: Exec, systemId: string): Promise<Map<string, Row>> {
  // Only the parts that aren't on their newest state, with both states: usually none. Every state
  // of every part was sent before, on each system page too (0.13 MB a view, 2026-12-23).
  const newest = x
    .selectDistinctOn([partVersions.partId], { id: partVersions.id, partId: partVersions.partId })
    .from(partVersions)
    .innerJoin(systemVersions, eq(systemVersions.id, partVersions.versionId))
    .where(and(eq(systemVersions.systemId, systemId), eq(systemVersions.state, "committed")))
    .orderBy(partVersions.partId, desc(systemVersions.seq))
    .as("newest");
  const at = alias(partVersions, "at_row");
  const behind = await x
    .select({ row: rowColumns, at: { change: at.change, snapshot: at.snapshot } })
    .from(newest)
    .innerJoin(parts, and(eq(parts.id, newest.partId), eq(parts.systemId, systemId), eq(parts.isManual, false), sql`${parts.versionRowId} is distinct from ${newest.id}`))
    .innerJoin(partVersions, eq(partVersions.id, newest.id))
    .innerJoin(systemVersions, eq(systemVersions.id, partVersions.versionId))
    .leftJoin(at, eq(at.id, parts.versionRowId));
  const held = new Map<string, Row>();
  for (const { row, at } of behind) {
    // A newer row exists only for a real change, so a shape unknown on either side counts as changed.
    const unknownShape = !at?.snapshot.sig || !row.snapshot.sig;
    const differs = !at || at.change === "removed" || row.change === "removed" || unknownShape || !sameState(at.snapshot, row.snapshot);
    if (differs) held.set(row.partId, { ...row, seq: row.seq ?? 0 });
  }
  return held;
}

export type VersionEntry = {
  id: string;
  seq: number;
  label: string; // "V70"
  name: string | null;
  at: string | null;
  by: string | null;
  changes: (VersionChange & { rowId: string | null })[];
};

export type VersionList = { versions: VersionEntry[]; currentId: string | null; latestId: string | null };

// The Versions window: every committed version, newest first, with its parts' changes. A database
// read only, made when the window opens (/api/systems/<id>/versions), not on every page view.
export async function listVersions(systemId: string): Promise<VersionList> {
  const [versions, rows, [system]] = await Promise.all([
    db
      .select({
        v: { id: systemVersions.id, seq: systemVersions.seq, name: systemVersions.name, onshapeRef: systemVersions.onshapeRef, committedAt: systemVersions.committedAt, changes: systemVersions.changes },
        by: members.name,
      })
      .from(systemVersions)
      .leftJoin(members, eq(members.id, systemVersions.committedBy))
      .where(and(eq(systemVersions.systemId, systemId), eq(systemVersions.state, "committed")))
      .orderBy(desc(systemVersions.seq)),
    db
      .select({ id: partVersions.id, partId: partVersions.partId, versionId: partVersions.versionId })
      .from(partVersions)
      .innerJoin(systemVersions, eq(systemVersions.id, partVersions.versionId))
      .where(and(eq(systemVersions.systemId, systemId), eq(systemVersions.state, "committed"))),
    db.select({ currentVersionId: systems.currentVersionId }).from(systems).where(eq(systems.id, systemId)),
  ]);
  const rowOf = new Map(rows.map((r) => [`${r.versionId}|${r.partId}`, r.id]));
  return {
    versions: versions.map(({ v, by }) => ({
      id: v.id,
      seq: v.seq ?? 0,
      label: versionLabel(v),
      name: v.name,
      at: v.committedAt?.toISOString() ?? null,
      by,
      changes: v.changes.map((c) => ({ ...c, rowId: c.partId ? (rowOf.get(`${v.id}|${c.partId}`) ?? null) : null })),
    })),
    currentId: system?.currentVersionId ?? versions[0]?.v.id ?? null,
    latestId: versions[0]?.v.id ?? null,
  };
}

// Puts a part on a committed state: its Onshape fields (those the team didn't override),
// reference and shape, or hides it for a state where it isn't in the assembly. App data
// (status, notes, counters…) is never touched, but an order on its way keeps its amount (`amounts`,
// from orderAmounts). History rows go into `batchId`.
async function pointPart(tx: Tx, part: typeof parts.$inferSelect, row: Row | null, memberId: string, batchId: string, amounts: Map<string, number | null>) {
  const now = new Date();
  const kept: PartChanges = amounts.has(part.id) ? { orderQty: amounts.get(part.id) } : {};
  if (!row || row.change === "removed") {
    const { set, history } = planPartUpdate(part, kept, "sync");
    await tx
      .update(parts)
      .set({ ...set, removedFromCadAt: part.removedFromCadAt ?? now, dismissedAt: null, versionRowId: row?.id ?? null })
      .where(eq(parts.id, part.id));
    if (history.length) await tx.insert(partHistory).values(history.map((h) => ({ partId: part.id, ...h, memberId, via: "sync" as const, batchId })));
    return;
  }
  const s = row.snapshot;
  const changes: PartChanges = { ...kept };
  for (const field of ONSHAPE_FIELDS) {
    if (!part.overriddenFields.includes(field) && part[field] !== s[field]) Object.assign(changes, { [field]: s[field] });
  }
  const { set, history } = planPartUpdate(part, changes, "sync");
  await tx
    .update(parts)
    .set({
      ...set,
      sourceDid: s.sourceDid,
      sourceWid: s.sourceWid,
      sourceWvm: s.sourceWvm,
      sourceEid: s.sourceEid,
      onshapePartId: s.onshapePartId,
      onshapeName: s.onshapeName,
      shapeSig: s.sig ?? part.shapeSig,
      geometry: { ...(part.geometry ?? {}), onshapeMaterial: s.onshapeMaterial ?? undefined },
      removedFromCadAt: part.dismissedAt ? part.removedFromCadAt : null,
      versionRowId: row.id,
      ...(history.length ? { lastModifiedAt: now, lastModifiedBy: memberId } : {}),
    })
    .where(eq(parts.id, part.id));
  if (history.length) await tx.insert(partHistory).values(history.map((h) => ({ partId: part.id, ...h, memberId, via: "sync" as const, batchId })));
}

// What each part's order keeps through those moves (lib/parts/keptAmounts.ts), before any is made.
const orderAmounts = (tx: Tx, moves: RevertMove[]) =>
  keptAmounts(
    tx,
    moves.map(({ part, row }) => {
      const s = row && row.change !== "removed" ? row.snapshot : null;
      return { part, leaves: !s, returns: !!s && !!part.removedFromCadAt && !part.dismissedAt, quantity: s && !part.overriddenFields.includes("quantity") ? s.quantity : undefined };
    }),
  );

// Revert (plan/system-versioning.md §6): every part goes back to its state in the version, parts
// added since are hidden and parts removed since come back. No new version is made: the newer
// ones stay, and the parts that differ from them are Outdated. Onshape isn't touched. A waiting
// draft is dropped; the next check lists only what is new in Onshape.
// `tx` joins a caller's transaction (Delete version); `check` sees every part that would move, and
// the state it would take, before anything is written, and may refuse by throwing.
export type RevertMove = { part: typeof parts.$inferSelect; row: Row | null };
export async function revertSystem(systemId: string, versionId: string, memberId: string, opts: { tx?: Tx; check?: (moves: RevertMove[]) => void } = {}) {
  const run = async (tx: Tx) => {
    const [system] = await tx.select().from(systems).where(eq(systems.id, systemId)).for("update");
    const [version] = await tx
      .select()
      .from(systemVersions)
      .where(and(eq(systemVersions.id, versionId), eq(systemVersions.systemId, systemId), eq(systemVersions.state, "committed")));
    if (!system || !version) throw new VersionError("That version is gone.");
    const seq = version.seq ?? 0;
    const rows = await rowsOf(tx, systemId);
    const target = new Map<string, Row>();
    for (const r of rows) if (r.seq <= seq) target.set(r.partId, r);
    const touched = [...new Set(rows.map((r) => r.partId))];
    const list = touched.length ? await tx.select().from(parts).where(inArray(parts.id, touched)) : [];
    const moves = list.map((part) => ({ part, row: target.get(part.id) ?? null })).filter(({ part, row }) => (row?.id ?? null) !== part.versionRowId);
    opts.check?.(moves);
    const batchId = randomUUID();
    const amounts = await orderAmounts(tx, moves);
    let moved = 0;
    for (const { part, row } of moves) {
      await pointPart(tx, part, row, memberId, batchId, amounts);
      moved++;
    }
    await tx.delete(systemVersions).where(and(eq(systemVersions.systemId, systemId), eq(systemVersions.state, "draft")));
    await tx.update(systems).set({ currentVersionId: version.id }).where(eq(systems.id, systemId));
    return { label: versionLabel(version), moved };
  };
  return opts.tx ? run(opts.tx) : db.transaction(run);
}

// An Outdated part's Update after a Revert: the part takes its newest committed state. When no
// part is held back any more, the system is on its latest version again.
export async function updatePartToLatest(systemId: string, partId: string, memberId: string) {
  return db.transaction(async (tx) => {
    await tx.select({ id: systems.id }).from(systems).where(eq(systems.id, systemId)).for("update");
    const held = await heldParts(tx, systemId);
    const row = held.get(partId);
    if (!row) throw new VersionError("This part is already up to date.");
    const [part] = await tx.select().from(parts).where(eq(parts.id, partId));
    await pointPart(tx, part, row, memberId, randomUUID(), await orderAmounts(tx, [{ part, row }]));
    if (held.size === 1) {
      const [latest] = await tx
        .select({ id: systemVersions.id })
        .from(systemVersions)
        .where(and(eq(systemVersions.systemId, systemId), eq(systemVersions.state, "committed")))
        .orderBy(desc(systemVersions.seq))
        .limit(1);
      if (latest) await tx.update(systems).set({ currentVersionId: latest.id }).where(eq(systems.id, systemId));
    }
  });
}

export type PartVersionEntry = {
  id: string; // the part's version row
  versionId: string;
  seq: number;
  label: string; // "V70"
  name: string | null;
  at: string | null;
  by: string | null;
  change: VersionChange; // this part's change in that version
  current: boolean; // the state the BOM shows now
  released: string[]; // the fab statuses the part was sent to at this version: "Released", "Reproduction"…
};

// The part's own Versions window (plan/fab-version-lock.md §3): only the versions that added,
// changed or removed this part, newest first, with the times it was released at each. A
// database read only.
export async function listPartVersions(partId: string): Promise<{ systemId: string | null; entries: PartVersionEntry[] }> {
  const [[part], rows, releases] = await Promise.all([
    db.select({ systemId: parts.systemId, versionRowId: parts.versionRowId }).from(parts).where(eq(parts.id, partId)),
    db
      .select({ row: partVersions, v: systemVersions, by: members.name })
      .from(partVersions)
      .innerJoin(systemVersions, eq(systemVersions.id, partVersions.versionId))
      .leftJoin(members, eq(members.id, systemVersions.committedBy))
      .where(and(eq(partVersions.partId, partId), eq(systemVersions.state, "committed")))
      .orderBy(desc(systemVersions.seq)),
    db.select({ rowId: schema.partReleases.rowId, versionId: schema.partReleases.versionId, status: schema.partReleases.status }).from(schema.partReleases).where(eq(schema.partReleases.partId, partId)),
  ]);
  if (!part) return { systemId: null, entries: [] };
  return {
    systemId: part.systemId,
    entries: rows.map(({ row, v, by }) => {
      const change: VersionChange = v.changes.find((c) => c.partId === partId) ?? {
        key: row.id,
        partId,
        change: row.change === "baseline" ? "added" : row.change,
        name: row.snapshot.onshapeName ?? "Part",
        partNumber: row.snapshot.partNumber,
        fields: {},
        geometry: false,
        ...(row.change === "baseline" ? { note: "Baseline" } : {}),
      };
      const released = releases.filter((r) => r.rowId === row.id || (!r.rowId && r.versionId === v.id)).map((r) => r.status);
      return {
        id: row.id,
        versionId: v.id,
        seq: v.seq ?? 0,
        label: versionLabel(v),
        name: v.name,
        at: v.committedAt?.toISOString() ?? null,
        by,
        change,
        current: row.id === part.versionRowId,
        released: [...new Set(released)],
      };
    }),
  };
}
