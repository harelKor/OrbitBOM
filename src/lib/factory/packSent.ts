import type { PackFile, PackSent } from "@/db/schema";
import { shapeChanged } from "@/lib/versions/shapeChanged";

// What a factory pack was sent with (Harel, 2026-12-31): the zip that was downloaded, and once a member
// says it went out, its files kept as sent, to tick a delivery against and to see when CAD changed a part
// since. Pure; the saves are in packStore.ts.

// Where a file's part is for this pack: still waiting to go ("waits"), at the factory ("there"), or past
// it ("back": in QA, on the shelf, at its next machine). "out": not in the pack any more, or taken back to Not Started.
export type PartAt = "waits" | "there" | "back" | "out";

const byPart = (files: readonly PackFile[] | undefined) => new Map((files ?? []).map((f) => [f.partId, f]));
const sameShape = (a: PackFile, b: PackFile) => (a.shapeSig && b.shapeSig ? a.shapeSig === b.shapeSig : a.version === b.version);
const sameFile = (a: PackFile, b: PackFile) => a.quantity === b.quantity && sameShape(a, b);

// What the factory has once these go out too. A file sent again replaces the one before; what came of it
// still counts when only the amount changed.
export function sentWith(was: PackSent | null, files: readonly PackFile[], at: string): PackSent {
  const had = byPart(was?.sent?.files);
  const now = byPart(files);
  const next = files.map((f): PackFile => {
    const old = had.get(f.partId);
    return { ...f, at, ...(old?.came && sameShape(old, f) && { came: Math.min(old.came, f.quantity) }) };
  });
  return { sent: { at, files: [...(was?.sent?.files ?? []).filter((f) => !now.has(f.partId)), ...next] } };
}

// The zip still to be answered for. One whose parts all moved on by their own status buttons went out:
// nothing to ask. A changed file of a part that was sent before is always asked about, since its status
// says nothing about the new file.
export function toSend(sent: PackSent | null, at: (partId: string) => PartAt): { at: string; files: PackFile[] } | null {
  const zip = sent?.zip;
  if (!zip) return null;
  const had = byPart(sent.sent?.files);
  return zip.files.some((f) => at(f.partId) === "waits" || (had.has(f.partId) && at(f.partId) !== "out")) ? zip : null;
}

// As it stands: with a zip that went out by status counted as sent.
export function settled(sent: PackSent | null, at: (partId: string) => PartAt): PackSent | null {
  return sent?.zip && !toSend(sent, at) ? sentWith(sent, sent.zip.files, sent.zip.at) : sent;
}

// A zip was downloaded. The same files as the factory has already ask nothing; the rest wait for "Sent?".
export function recordZip(was: PackSent | null, files: readonly PackFile[], now: string, at: (partId: string) => PartAt): PackSent {
  const base = settled(was, at);
  const had = byPart(base?.sent?.files);
  const fresh = files.filter((f) => at(f.partId) === "waits" || !had.has(f.partId) || !sameFile(had.get(f.partId)!, f));
  return { ...(base?.sent && { sent: base.sent }), ...(fresh.length && { zip: { at: now, files: fresh } }) };
}

export type PartNow = {
  at: PartAt;
  failedAt: string | null; // its last QA, when it failed
  gone: boolean; // off the BOM
  quantity: number;
  shapeSig: string | null;
  version: string | null;
};
export type SentLine = {
  partId: string;
  name: string;
  quantity: number;
  version: string | null;
  came: number;
  there: boolean; // at the factory still: what came is ticked here
  changed: { shape: boolean; now: string | null; quantity: number | null; gone: boolean } | null;
};
export type PackView = {
  ask: { at: string; parts: number } | null; // "Sent to Zivudim?"
  at: string | null; // when it was last sent
  lines: SentLine[];
  stamp: string; // what the member saw, so two phones don't tick one delivery twice
};

export const stampOf = (sent: PackSent | null) => (sent?.sent ? `${sent.sent.at}:${sent.sent.files.map((f) => f.came ?? 0).join(",")}` : "");

export function packView(kept: PackSent | null, now: ReadonlyMap<string, PartNow>): PackView | null {
  if (!kept) return null;
  const at = (id: string): PartAt => now.get(id)?.at ?? "out";
  const sent = settled(kept, at);
  const zip = toSend(kept, at);
  const lines = (sent?.sent?.files ?? []).map((f): SentLine => {
    const p = now.get(f.partId);
    // Past the factory by its status, or checked at QA since (a failed part leaves its pack): it came.
    const back = p?.at === "back" || (p?.at === "out" && !!p.failedAt && p.failedAt > f.at);
    const shape = !!p && shapeChanged(f.shapeSig, p.shapeSig);
    const amount = p && !p.gone && p.at !== "out" && p.quantity !== f.total ? p.quantity : null;
    const gone = !p || p.gone;
    return {
      partId: f.partId,
      name: f.name,
      quantity: f.quantity,
      version: f.version,
      came: back ? f.quantity : Math.min(f.came ?? 0, f.quantity),
      there: p?.at === "there",
      changed: shape || amount !== null || gone ? { shape, now: p?.version ?? null, quantity: amount, gone } : null,
    };
  });
  return { ask: zip && { at: zip.at, parts: zip.files.length }, at: sent?.sent?.at ?? null, lines, stamp: stampOf(sent) };
}

export const cameOf = (v: PackView) => ({ came: v.lines.reduce((n, l) => n + l.came, 0), of: v.lines.reduce((n, l) => n + l.quantity, 0) });

// A delivery: how many more of each came. Answers the parts that are now all here.
export function withCame(sent: PackSent, more: ReadonlyMap<string, number>): { sent: PackSent; full: string[] } {
  const full: string[] = [];
  const files = (sent.sent?.files ?? []).map((f) => {
    const n = more.get(f.partId) ?? 0;
    if (n <= 0) return f;
    const came = Math.min(f.quantity, (f.came ?? 0) + n);
    if (came === f.quantity) full.push(f.partId);
    return { ...f, came };
  });
  return { sent: { ...sent, sent: sent.sent && { ...sent.sent, files } }, full };
}
