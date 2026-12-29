"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { makeSuggestedBatches, type SuggestedResult } from "@/app/(app)/groups/suggest-actions";
import { getMachine } from "@/config/machines";
import type { Priority } from "@/config/priorities";
import { Thumb } from "@/components/bom/Thumb";
import { usePartDetails } from "@/components/bom/PartDetailsHost";
import type { SaveFn } from "@/components/bom/fields";
import { partTitle, type CardPart } from "@/components/bom/types";
import { Dialog } from "@/components/Dialog";
import { Checkbox } from "@/components/ui/Checkbox";
import { Chevron } from "@/components/ui/Chevron";
import { Notice } from "@/components/ui/Notice";
import { toast } from "@/components/ui/Toaster";
import { shortDay } from "@/lib/dates";
import type { SuggestData, SuggestMaker } from "@/lib/data/fabSuggest";
import type { BatchNeed } from "@/lib/fab";
import { applyEdits, canMove, piecesLeft, shortRows, suggestBatches, takesStock, type Blocked, type EditedRow, type Edits, type Reason, type ShelfFact } from "@/lib/fab/suggestBatches";
import { safeAction } from "@/lib/safeAction";
import { BATCH_PRIORITIES, batchStage, priorityColor, type Batch } from "./fabModel";

// Shop Fab's Plan, "Suggest batches" (Harel, 2026-12-29): the parts waiting to be made, already put into
// batches (lib/fab/suggestBatches.ts); the lead changes what they want and makes them all at once. The
// suggestion follows the page: a part given its material from here joins its row at once.
type Hand = { madeBy?: string; priority?: Priority };
const NO_EDITS: Edits = { out: new Set(), moved: {}, off: new Set() };
const flip = (set: ReadonlySet<string>, key: string) => {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
};

export function SuggestBatches({ robotId, loose, parts, batches, needs, machine, memberNames, buildNames, saveFor, onClose }: {
  robotId: string;
  loose: CardPart[]; // the waiting ones the page's filters show
  parts: CardPart[]; // every part of the robot, for the batches' members
  batches: Batch[];
  needs?: Record<string, BatchNeed>; // by part: what waits for it, for the order
  machine?: string;
  memberNames: string[];
  buildNames: string[];
  saveFor: (id: string) => SaveFn;
  onClose: () => void;
}) {
  // Read again when the page's parts change: a new material has its own shelf.
  const [data, setData] = useState<SuggestData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/robots/${robotId}/fab-suggest`, { signal: stop.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        setData((await r.json()) as SuggestData);
        setFailed(false);
      })
      .catch(() => !stop.signal.aborted && setFailed(true));
    return () => stop.abort();
  }, [robotId, parts]);

  const [edits, setEdits] = useState(NO_EDITS);
  const [hands, setHands] = useState<Record<string, Hand>>({});
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [left, setLeft] = useState<{ id: string; name: string; why: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  // What didn't go in is said on top, where the button isn't.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (left.length || error) top.current?.scrollIntoView({ block: "center" });
  }, [left, error]);
  const [pending, start] = useTransition();

  const byId = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const members = useMemo(() => new Map(batches.map((b) => [b.id, parts.filter((p) => p.groups.some((g) => g.id === b.id))])), [batches, parts]);
  // A spare copy is made from its part's drawing.
  const waiting = useMemo(() => loose.map((p) => (p.spareOf && byId.get(p.spareOf)?.hasDrawing ? { ...p, hasDrawing: true } : p)), [loose, byId]);
  const { rows, blocked } = useMemo(
    () => (data ? suggestBatches({ parts: waiting, open: batches, membersOf: (id) => members.get(id) ?? [], facts: data, needs: needs ?? {}, machine }) : { rows: [], blocked: [] }),
    [data, waiting, batches, members, needs, machine],
  );
  const shown = useMemo(() => applyEdits(rows, edits), [rows, edits]);
  const short = useMemo(() => (data ? shortRows(shown, (id) => byId.get(id), data) : new Set<string>()), [data, shown, byId]);
  const picked = shown.filter((r) => r.on);
  const making = picked.filter((r) => !r.into).length;
  const adding = picked.length - making;

  // Batches each member still has here, with the ones given to them in this window.
  const load = new Map<string, number>();
  const give = (name: string | null | undefined) => name && load.set(name, (load.get(name) ?? 0) + 1);
  for (const b of batches) if (members.get(b.id)?.length && batchStage(members.get(b.id)!) !== "finished") give(b.madeBy);
  for (const r of picked) if (!r.into) give(hands[r.key]?.madeBy);

  const make = () =>
    start(async () => {
      setError(null);
      const nameOf = new Map(picked.flatMap((r) => r.taking).map((id) => [id, byId.get(id) ? partTitle(byId.get(id)!) : ""]));
      const r: SuggestedResult = await safeAction(() =>
        makeSuggestedBatches(
          robotId,
          picked.map((row) => ({ machine: row.machine, stock: row.stock, ids: row.taking, into: row.into, madeBy: hands[row.key]?.madeBy || null, priority: hands[row.key]?.priority ?? row.priority })),
        ),
      );
      if (r.error) return setError(r.error);
      const n = (r.made ?? 0) + (r.added ?? 0);
      if (n) toast(r.made ? (r.made === 1 ? "Made 1 batch" : `Made ${r.made} batches`) : r.added === 1 ? "Added to 1 batch" : `Added to ${r.added} batches`);
      if (!r.left?.length) return onClose();
      // What was made leaves the list with the page's refresh; the rest is suggested anew, what the lead
      // didn't want still unticked.
      setLeft(r.left.map((l) => ({ ...l, name: nameOf.get(l.id) ?? "" })));
      setEdits({ ...NO_EDITS, out: new Set([...edits.out, ...shown.filter((r) => !r.on).flatMap((r) => r.ids)]) });
      setHands({});
      setOpenRow(null);
    });

  const cant = blocked.reduce((n, b) => n + b.ids.length, 0);
  return (
    <Dialog open onClose={onClose} title="Suggested batches" sheet width="w-[min(46rem,calc(100vw-2rem))]">
      <div className="space-y-4">
        <div ref={top} className="space-y-4 empty:hidden">
          {error && <Notice tone="error">{error}</Notice>}
          {failed && !data && <Notice tone="error">Couldn&apos;t load. Close this and try again.</Notice>}
          {left.length > 0 && (
            <Notice tone="warning">
              <p className="font-semibold">Left out</p>
              <ul>
                {left.map((l) => (
                  <li key={l.id}>
                    <span translate="no" className="font-semibold">{l.name}</span> · <span>{l.why}</span>
                  </li>
                ))}
              </ul>
            </Notice>
          )}
        </div>
        {!data && !failed && <p className="py-10 text-center text-sm text-muted">Loading…</p>}
        {data && !shown.length && <p className="py-6 text-center text-sm text-muted">{cant ? "No part can start yet." : "No parts are waiting to be made."}</p>}
        {data && shown.length > 0 && (
          <ul className="space-y-3">
            {shown.map((r) => (
              <Row
                key={r.key}
                row={r}
                all={shown}
                byId={byId}
                shelf={r.itemId ? data.shelf[r.itemId] : undefined}
                short={short.has(r.key)}
                joins={r.into ? batches.find((b) => b.id === r.into) : undefined}
                joinsParts={r.into ? (members.get(r.into)?.length ?? 0) : 0}
                hand={hands[r.key] ?? {}}
                makers={data.makers}
                memberNames={memberNames}
                buildNames={buildNames}
                load={load}
                open={openRow === r.key}
                out={edits.out}
                saveFor={saveFor}
                onOpen={() => setOpenRow((o) => (o === r.key ? null : r.key))}
                onTick={() => setEdits((e) => (r.on ? { ...e, off: flip(e.off, r.key) } : { ...e, off: new Set([...e.off].filter((k) => k !== r.key)), out: r.taking.length ? e.out : new Set([...e.out].filter((id) => !r.ids.includes(id))) }))}
                onTake={(id) => setEdits((e) => ({ ...e, out: flip(e.out, id) }))}
                onMove={(id, to) => setEdits((e) => ({ ...e, moved: { ...e.moved, [id]: to } }))}
                onHand={(h) => setHands((all) => ({ ...all, [r.key]: { ...all[r.key], ...h } }))}
              />
            ))}
          </ul>
        )}
        {cant > 0 && (
          <section className="space-y-3 border-t border-line pt-4">
            <h3 className="font-semibold">{`Can't start (${cant})`}</h3>
            {blocked.map((b) => (
              <BlockedParts key={b.key} blocked={b} byId={byId} saveFor={saveFor} />
            ))}
          </section>
        )}
        {shown.length > 0 && (
          <div className="sticky bottom-0 z-[1] -mx-5 -mb-5 border-t border-line bg-surface px-5 py-3 max-sm:-mx-4 max-sm:-mb-[max(1.25rem,env(safe-area-inset-bottom))] max-sm:px-4 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button type="button" className="btn-primary min-h-12 w-full justify-center text-base font-bold active:scale-[0.98]" disabled={pending || !picked.length} onClick={make}>
              {pending ? "Making…" : makeLabel(making, adding)}
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

const batchesWord = (n: number) => (n === 1 ? "1 batch" : `${n} batches`);
function makeLabel(making: number, adding: number) {
  if (!making && !adding) return "Nothing ticked";
  if (!adding) return `Make ${batchesWord(making)}`;
  return making ? `Make ${batchesWord(making)}, add to ${adding}` : `Add to ${batchesWord(adding)}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
// "2 full sheets · 1 offcut"
function shelfText({ kind, full, rest }: ShelfFact): string {
  if (kind === "other") return plural(full + rest, "piece", "pieces");
  const whole = full ? (kind === "plate" ? plural(full, "full sheet", "full sheets") : plural(full, "full bar", "full bars")) : null;
  return [whole, rest ? plural(rest, "offcut", "offcuts") : null].filter(Boolean).join(" · ");
}

const FIRST_PICTURES = 7;

function Row({ row, all, byId, shelf, short, joins, joinsParts, hand, makers, memberNames, buildNames, load, open, out, saveFor, onOpen, onTick, onTake, onMove, onHand }: {
  row: EditedRow;
  all: EditedRow[];
  byId: Map<string, CardPart>;
  shelf?: ShelfFact;
  short: boolean;
  joins?: Batch;
  joinsParts: number;
  hand: Hand;
  makers: SuggestMaker[];
  memberNames: string[];
  buildNames: string[];
  load: Map<string, number>;
  open: boolean;
  out: ReadonlySet<string>;
  saveFor: (id: string) => SaveFn;
  onOpen: () => void;
  onTick: () => void;
  onTake: (id: string) => void;
  onMove: (id: string, to: string) => void;
  onHand: (h: Hand) => void;
}) {
  const list = row.ids.flatMap((id) => byId.get(id) ?? []);
  const taking = list.filter((p) => row.taking.includes(p.id));
  const machine = getMachine(row.machine)?.name ?? row.machine;
  const priority = hand.priority ?? row.priority;
  // Several rows of one stock are told apart by a number.
  const same = all.filter((r) => r.machine === row.machine && r.stockKey === row.stockKey);
  const numberOf = (r: EditedRow) => same.indexOf(r) + 1;
  const pieces = taking.reduce((n, p) => n + piecesLeft(p), 0);
  return (
    <li className={`rounded-xl border bg-surface transition-opacity ${row.on ? "border-line-strong" : "border-line opacity-60"}`}>
      <div className="flex items-start gap-1 p-2 max-sm:flex-wrap">
        <Checkbox checked={row.on} onChange={onTick} label={`${machine} · ${row.title}`} />
        <button type="button" onClick={onOpen} aria-expanded={open} className="press min-w-0 flex-1 space-y-1.5 rounded-lg py-1.5 text-left active:scale-[0.99]">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-tight">
            <span className="font-bold" style={{ color: priorityColor(priority) }}>{machine}</span>
            <span translate="no" className="font-semibold break-words">{row.title}</span>
            {same.length > 1 && <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-bold text-fg-2 tabular-nums">{numberOf(row)}</span>}
            {row.again && <span className="rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">Make again</span>}
          </span>
          <span className="flex flex-wrap gap-x-2 text-sm text-muted tabular-nums">
            <span>{`${plural(taking.length, "part", "parts")}, ${plural(pieces, "piece", "pieces")}`}</span>
            {shelf && takesStock(taking) && (
              <span className="flex flex-wrap gap-x-1">
                <span>On the shelf:</span>
                <span>{shelfText(shelf)}</span>
              </span>
            )}
            {!row.itemId && takesStock(taking) && <span>Not linked to an inventory item</span>}
            {short && <span className="font-semibold text-amber-700 dark:text-amber-400">Not enough for all of it</span>}
          </span>
          {!open && (
            <span className="flex flex-wrap items-center gap-1.5">
              {taking.slice(0, FIRST_PICTURES).map((p) => (
                <Thumb key={p.id} part={p} size={40} />
              ))}
              {taking.length > FIRST_PICTURES && <span className="text-xs font-semibold text-muted tabular-nums">{`+${taking.length - FIRST_PICTURES}`}</span>}
            </span>
          )}
        </button>
        <div className="flex items-center gap-2 max-sm:order-last max-sm:w-full max-sm:pl-12 sm:w-44 sm:flex-col sm:items-stretch sm:py-1">
          {joins ? (
            <span className="flex min-h-9 flex-wrap items-center gap-x-1.5 text-sm font-semibold text-accent">
              <span>{`Joins the batch of ${joinsParts} from ${shortDay(joins.createdAt)}`}</span>
              {joins.madeBy && <span translate="no">· {joins.madeBy}</span>}
            </span>
          ) : (
            <>
              <select className="input min-h-9 min-w-0 py-1 text-sm max-sm:flex-1 sm:w-full" value={hand.madeBy ?? ""} onChange={(e) => onHand({ madeBy: e.target.value })} aria-label="Who the batch is for">
                <option value="">For nobody yet</option>
                <MakersByLoad machine={row.machine} makers={makers} memberNames={memberNames} buildNames={buildNames} load={load} />
              </select>
              <select className="input min-h-9 py-1 text-sm max-sm:w-auto sm:w-full" value={priority} onChange={(e) => onHand({ priority: e.target.value as Priority })} aria-label="Priority of the new batch">
                <option value="normal">No priority</option>
                {BATCH_PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        <button type="button" onClick={onOpen} aria-label={open ? "Hide the parts" : "Show the parts"} className="press flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-raised pointer-coarse:h-11 pointer-coarse:w-11">
          <Chevron open={open} small />
        </button>
      </div>
      {open && (
        <ul className="divide-y divide-line border-t border-line px-2">
          {list.map((p) => (
            <PartLine key={p.id} part={p} save={saveFor(p.id)} on={!out.has(p.id)} onTake={() => onTake(p.id)} targets={same.filter((r) => canMove(row, r)).map((r) => ({ key: r.key, n: numberOf(r), parts: r.taking.length }))} onMove={(to) => onMove(p.id, to)} />
          ))}
        </ul>
      )}
    </li>
  );
}

// The members who have this machine first, the one with the fewest batches on top; then the Build Team
// and everyone else, as every other list of makers.
function MakersByLoad({ machine, makers, memberNames, buildNames, load }: { machine: string; makers: SuggestMaker[]; memberNames: string[]; buildNames: string[]; load: Map<string, number> }) {
  const n = (name: string) => load.get(name) ?? 0;
  const on = [...new Set(makers.filter((m) => m.machines.includes(machine)).map((m) => m.name))].sort((a, b) => n(a) - n(b) || a.localeCompare(b));
  const build = [...new Set(buildNames)].filter((x) => !on.includes(x));
  const rest = [...new Set(memberNames)].filter((x) => !on.includes(x) && !build.includes(x));
  const group = (label: string, names: string[]) =>
    names.length > 0 && (
      <optgroup label={label}>
        {names.map((name) => (
          <option key={name} value={name} className="bg-surface font-normal text-fg">
            {n(name) ? `${name} · ${batchesWord(n(name))}` : name}
          </option>
        ))}
      </optgroup>
    );
  return (
    <>
      {group(getMachine(machine)?.name ?? machine, on)}
      {group("Build team", build)}
      {group(on.length || build.length ? "Everyone else" : "Members", rest)}
    </>
  );
}

function PartLine({ part, save, on, onTake, targets, onMove }: { part: CardPart; save: SaveFn; on: boolean; onTake: () => void; targets: { key: string; n: number; parts: number }[]; onMove: (to: string) => void }) {
  const show = usePartDetails(part, save);
  const title = partTitle(part);
  return (
    <li className="flex items-center gap-1 py-1">
      <Checkbox checked={on} onChange={onTake} label={title} />
      <button type="button" onClick={show} className={`press flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg text-left active:scale-[0.99] ${on ? "" : "opacity-50"}`}>
        <Thumb part={part} size={40} />
        <span className="min-w-0 flex-1">
          <span translate="no" className="block truncate text-sm font-semibold">{title}</span>
          <span translate="no" className="block truncate text-xs text-muted">
            <span className="mr-1.5 font-mono text-sm font-bold text-fg tabular-nums">×{piecesLeft(part)}</span>
            {part.systemName}
          </span>
        </span>
      </button>
      {targets.length > 0 && on && (
        <select className="input min-h-9 w-auto max-w-28 shrink-0 py-1 text-sm" value="" onChange={(e) => onMove(e.target.value)} aria-label="Move to another batch">
          <option value="">Move to…</option>
          {targets.map((t) => (
            <option key={t.key} value={t.key}>{`${t.n} · ${plural(t.parts, "part", "parts")}`}</option>
          ))}
        </select>
      )}
    </li>
  );
}

const REASONS: Record<Reason, string> = {
  material: "No material",
  drawing: "Lathe part with no drawing",
  machine: "No machine",
  shelf: "None on the shelf",
  size: "Too big for what's on the shelf",
};

function BlockedParts({ blocked, byId, saveFor }: { blocked: Blocked; byId: Map<string, CardPart>; saveFor: (id: string) => SaveFn }) {
  return (
    <div className="space-y-1.5">
      <p className="flex flex-wrap gap-x-2 text-sm">
        <span className="font-semibold text-rose-700 dark:text-rose-400">{REASONS[blocked.reason]}</span>
        {blocked.stock && <span translate="no" className="text-fg-2">{blocked.stock}</span>}
      </p>
      <ul className="flex flex-wrap gap-1.5">
        {blocked.ids.map((id) => {
          const p = byId.get(id);
          return p && <BlockedPart key={id} part={p} save={saveFor(id)} />;
        })}
      </ul>
    </div>
  );
}

function BlockedPart({ part, save }: { part: CardPart; save: SaveFn }) {
  const show = usePartDetails(part, save);
  return (
    <li className="min-w-0">
      <button type="button" onClick={show} className="press flex min-h-9 max-w-full items-center gap-1.5 rounded-lg border border-line bg-raised/50 py-1 pr-2.5 pl-1 text-sm font-medium hover:border-accent active:scale-[0.98] pointer-coarse:min-h-11">
        <Thumb part={part} size={28} />
        <span translate="no" className="min-w-0 truncate">{partTitle(part)}</span>
      </button>
    </li>
  );
}
