// Copy Robot B's setup to Robot A (plan/onshape-branches.md, Harel 2026-12-16). Robot B is built
// and set up first; later Robot A's systems are linked to the Robot A branch of the same Onshape
// documents. A system's twin is the other robot's system linked to the same document and tab on
// another branch (workspace). Its parts are matched to the twin's, and what a member set up on
// the twin's unchanged parts can be copied over in one batch (twinSetup.ts does the reading and
// writing). Plain functions here, so the matching is unit-tested.

import type { CotsLink } from "@/db/schema";
import type { PartChanges } from "./changes";
import type { AddedProcess } from "@/lib/status";
import { parseOnshapeUrl } from "@/lib/onshape/url";

// What matching reads of a part.
export type TwinPart = {
  id: string;
  isManual: boolean;
  classification: "inhouse" | "cots" | "external" | "undefined";
  sourceEid: string | null;
  onshapePartId: string | null;
  onshapeName: string | null;
  displayName: string | null;
  shapeSig: string | null;
  removedFromCadAt: Date | string | null;
  spareOf: string | null;
};

export type TwinPair = { partId: string; twinId: string };
export type TwinMatch = {
  // The same part with the same shape (or the same shape and name under a new part id): its setup
  // can be copied.
  unchanged: TwinPair[];
  // The same Onshape part with another shape (or a COTS part with another name): listed, never copied.
  changed: TwinPair[];
  // No twin part: new on this branch.
  unmatched: string[];
};

// Two systems are twins when their Final assemblies are the same document and tab on different
// workspaces (Onshape branches).
export function isTwinLink(a: string | null, b: string | null): boolean {
  const ra = a ? parseOnshapeUrl(a) : null;
  const rb = b ? parseOnshapeUrl(b) : null;
  return !!ra?.eid && !!rb?.eid && ra.did === rb.did && ra.eid === rb.eid && ra.wvmid !== rb.wvmid;
}

const norm = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
// Onshape's name for a part from Onshape (a member's rename stays on the twin only); a manual
// part's own name.
const nameOf = (p: TwinPart) => norm(p.isManual ? (p.displayName ?? p.onshapeName) : (p.onshapeName ?? p.displayName));
const keyOf = (p: TwinPart) => (!p.isManual && p.sourceEid && p.onshapePartId ? `${p.sourceEid}|${p.onshapePartId}` : null);
const live = (p: TwinPart) => !p.removedFromCadAt && !p.spareOf;
const sameName = (a: TwinPart, b: TwinPart) => !!nameOf(a) && nameOf(a) === nameOf(b);
const sameShape = (a: TwinPart, b: TwinPart) => !!a.shapeSig && a.shapeSig === b.shapeSig;
const isCots = (a: TwinPart, b?: TwinPart) => a.classification === "cots" || b?.classification === "cots";

// Each of `parts` against the twin system's `twins`, each twin part used once. Parts removed from
// CAD and spare copies take no part on either side.
export function matchTwinParts(parts: TwinPart[], twins: TwinPart[]): TwinMatch {
  const mine = parts.filter(live);
  const theirs = twins.filter(live);
  const used = new Set<string>();
  const done = new Set<string>();
  const out: TwinMatch = { unchanged: [], changed: [], unmatched: [] };
  const take = (list: TwinPart[], ok: (t: TwinPart) => boolean) => list.find((t) => !used.has(t.id) && ok(t));
  const pair = (p: TwinPart, t: TwinPart, unchanged: boolean) => {
    used.add(t.id);
    done.add(p.id);
    (unchanged ? out.unchanged : out.changed).push({ partId: p.id, twinId: t.id });
  };

  // 1. The same Onshape part (a branch keeps Part Studio and part ids).
  const byKey = new Map<string, TwinPart[]>();
  for (const t of theirs) {
    const k = keyOf(t);
    if (k) byKey.set(k, [...(byKey.get(k) ?? []), t]);
  }
  for (const p of mine) {
    const k = keyOf(p);
    const list = k ? byKey.get(k) : undefined;
    if (!list) continue;
    const t = take(list, (t) => sameShape(p, t)) ?? take(list, () => true);
    if (!t) continue;
    // A COTS part is the same bought part while its name stays (a configured library part
    // changes its name with its size); a made part while its shape stays. A shape not known on
    // either side falls back to the name.
    const unchanged = isCots(p, t) ? sameName(p, t) : p.shapeSig && t.shapeSig ? p.shapeSig === t.shapeSig : sameName(p, t);
    pair(p, t, unchanged);
  }

  // 2. A new part id with the same shape and name (the part was made again), and COTS by name.
  const onshape = theirs.filter((t) => !t.isManual);
  for (const p of mine) {
    if (done.has(p.id) || p.isManual) continue;
    const t = take(onshape, (t) => sameName(p, t) && (sameShape(p, t) || isCots(p, t)));
    if (t) pair(p, t, true);
  }

  // 3. Manual parts by name.
  const manual = theirs.filter((t) => t.isManual);
  for (const p of mine) {
    if (done.has(p.id) || !p.isManual) continue;
    const t = take(manual, (t) => sameName(p, t));
    if (t) pair(p, t, true);
  }

  out.unmatched = mine.filter((p) => !done.has(p.id)).map((p) => p.id);
  return out;
}

// What copying reads of a part's setup.
export type SetupRow = {
  displayName: string | null;
  partNumber: string | null;
  description: string | null;
  classification: "inhouse" | "cots" | "external" | "undefined";
  material: string | null;
  inventoryItemId: string | null;
  process1: string | null;
  addedProcesses: AddedProcess[];
  dxfFace: string | null;
  boxQty: number | null;
  cotsLinks: CotsLink[];
  unitPrice: number | null;
  cotsCategory: string | null;
  designerName: string | null;
  note: string | null;
  drawingUrl: string | null;
  overriddenFields: string[];
};

// Columns no part edit sets (PartChanges has no field for them), copied straight.
export type SetupExtra = Partial<Pick<SetupRow, "dxfFace" | "boxQty">>;

const empty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// What of the twin's setup the part takes: only what the part hasn't set itself, never statuses,
// counts, orders, assembly, spares, priority or deadline (Harel, 2026-12-16). A field Onshape
// fills (description, material, Process 1, Process 2) counts as set once a member changed it on
// the part (overriddenFields); Onshape's own value gives way to the twin's only where a member
// chose the twin's value, so a change made in Robot A's CAD isn't lost to Robot B's Onshape value.
export function setupToCopy(part: SetupRow, twin: SetupRow): { changes: PartChanges; extra: SetupExtra } {
  const changes: PartChanges = {};
  const extra: SetupExtra = {};
  for (const f of ["displayName", "partNumber", "designerName", "note", "drawingUrl", "cotsCategory", "unitPrice", "cotsLinks"] as const) {
    if (empty(part[f]) && !empty(twin[f])) (changes as Record<string, unknown>)[f] = twin[f];
  }
  for (const f of ["dxfFace", "boxQty"] as const) {
    if (empty(part[f]) && !empty(twin[f])) (extra as Record<string, unknown>)[f] = twin[f];
  }
  if (part.classification === "undefined" && twin.classification !== "undefined") changes.classification = twin.classification;

  const mine = (f: string) => part.overriddenFields.includes(f);
  const chosen = (f: string) => twin.overriddenFields.includes(f);
  for (const f of ["description", "material", "process1"] as const) {
    if (mine(f) || empty(twin[f]) || same(part[f], twin[f])) continue;
    if (empty(part[f]) || chosen(f)) (changes as Record<string, unknown>)[f] = twin[f];
  }
  // The material's inventory item goes with the material it names.
  if (!part.inventoryItemId && twin.inventoryItemId && same(changes.material ?? part.material, twin.material)) changes.inventoryItemId = twin.inventoryItemId;

  // Added processes (Onshape's Process 2 is the first), with nothing done. Taken too where the
  // twin only added processes after the part's own.
  const machines = (l: AddedProcess[]) => l.map((a) => a.machine);
  const extends_ = machines(part.addedProcesses).every((m, i) => machines(twin.addedProcesses)[i] === m);
  if (!mine("process2") && twin.addedProcesses.length && !same(machines(part.addedProcesses), machines(twin.addedProcesses)) && (!part.addedProcesses.length || chosen("process2") || extends_)) {
    changes.addedProcesses = twin.addedProcesses.map((a) => ({ machine: a.machine, qa: a.qa })) as PartChanges["addedProcesses"];
  }
  return { changes, extra };
}

export const hasSetupToCopy = (c: { changes: PartChanges; extra: SetupExtra }) => Object.keys(c.changes).length > 0 || Object.keys(c.extra).length > 0;
