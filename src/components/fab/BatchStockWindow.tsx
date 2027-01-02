"use client";

import { useEffect, useEffectEvent, useState, useTransition } from "react";
import { getMachine } from "@/config/machines";
import { keepBatchOffcut, notOurBatchStock, sameBatchStock, shareBatchStock, takeBatchStock, undoBatchStock } from "@/app/(app)/groups/actions";
import { Dialog } from "@/components/Dialog";
import { OutButton } from "@/components/inventory/OutButton";
import { FindButton } from "@/components/map/FindButton";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { partTitle, type CardPart } from "@/components/bom/types";
import { adviseStock, notCutFrom, offcutsOf, type BatchStockInfo, type StockLine, type StockQuestion } from "@/lib/fab/stockPlan";
import type { StockWindowData } from "@/lib/fab/batchStock";
import { safeAction } from "@/lib/safeAction";

// What a Shop Fab batch takes off the shelf and what comes back (plan/batch-stock-moves.md, Harel
// 2026-12-24): the windows and the open batch's line about it.

// "another": one more sheet for a batch that has one. "offcut": a plate answered with nothing left
// after all has one.
export type StockAsk = Exclude<StockQuestion, null> | "another" | "offcut";
export const ASK_LABEL: Record<Exclude<StockQuestion, null>, string> = { take: "Which sheet?", keep: "Keep the offcut?", putBack: "Put the sheet back?", same: "Same sheet?" };

const pieces = (list: StockLine["taken"]) => list.map((t) => `${t.count} × ${t.label}`).join(" + ");
const LINK = "press min-h-9 rounded-md px-1 text-sm font-semibold text-accent hover:underline disabled:opacity-50 pointer-coarse:min-h-11";
const STEP = "press flex h-9 w-9 items-center justify-center rounded-lg border border-line-strong text-lg font-bold active:scale-[0.98] disabled:opacity-30 pointer-coarse:h-11 pointer-coarse:w-11";

type BatchName = { id: string; machine: string | null };

export function BatchStockWindow({
  batch,
  ask,
  info,
  machines,
  members,
  onAnother,
  onClose,
}: {
  batch: BatchName;
  ask: StockAsk;
  info: BatchStockInfo;
  machines: BatchName[]; // the page's batches, to name the ones whose sheet can be shared
  members: CardPart[];
  onAnother: () => void; // "Another one": asks which
  onClose: () => void;
}) {
  const [data, setData] = useState<StockWindowData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const open = info.lines.find((l) => l.open && l.answer === "taken");
  const run = (task: () => Promise<{ error?: string }>) =>
    start(async () => {
      const r = await safeAction(task);
      if (r.error) toast(r.error, true);
      else onClose();
    });

  const loaded = useEffectEvent((d: StockWindowData) => {
    // Nothing worth keeping is left of the sheet: answered by itself, with no question.
    if (ask === "keep" && d.sized && !d.unmeasured && d.parts.length && !offcutsOf(d, d.taken).length) return run(() => keepBatchOffcut(batch.id, info.stamp, []));
    setData(d);
  });
  useEffect(() => {
    if (ask === "putBack" || ask === "same") return;
    let live = true;
    fetch(`/api/groups/${batch.id}/stock`)
      .then(async (res) => {
        const body = await res.json();
        if (!live) return;
        if (res.ok) loaded(body as StockWindowData);
        else setProblem(body.error ?? "The shelf didn't load.");
      })
      .catch(() => live && setProblem("The shelf didn't load."));
    return () => {
      live = false;
    };
  }, [batch.id, ask]);

  if (ask === "putBack")
    return (
      <Dialog open onClose={onClose} title="Put the sheet back?" sheet>
        <div className="space-y-4">
          <p className="text-sm text-fg-2">
            <span className="font-mono text-lg font-bold text-fg tabular-nums">{open && pieces(open.taken)}</span>
            <br />
            Nobody started this batch, so its sheet can go back on the shelf.
          </p>
          <button type="button" disabled={pending || !open} onClick={() => run(() => undoBatchStock(batch.id, info.stamp, open!.id))} className="btn-primary min-h-12 w-full justify-center text-base font-bold active:scale-[0.98]">
            Put it back
          </button>
          <button type="button" onClick={onClose} className={LINK}>
            It&apos;s already cut
          </button>
        </div>
      </Dialog>
    );

  if (ask === "same") {
    const line = open ?? info.lines.at(-1);
    const { joined, again } = line ? notCutFrom(line, members.map((p) => ({ id: p.id, failedAt: p.qaFail?.at ?? null, part: p }))) : { joined: [], again: [] };
    return (
      <Dialog open onClose={onClose} title="Same sheet, or another one?" sheet>
        <div className="space-y-4">
          {line && <p className="font-mono text-lg font-bold tabular-nums">{`${pieces(line.taken)} taken`}</p>}
          <SameParts title="Joined since" parts={joined.map((p) => p.part)} />
          <SameParts title="Made again after QA" parts={again.map((p) => p.part)} />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={pending} onClick={() => run(() => sameBatchStock(batch.id, info.stamp))} className="btn-primary min-h-12 justify-center text-base font-bold active:scale-[0.98]">
              Same sheet
            </button>
            <button type="button" disabled={pending} onClick={onAnother} className="btn min-h-12 justify-center text-base font-bold active:scale-[0.98]">
              Another one
            </button>
          </div>
          <button type="button" onClick={onClose} className={LINK}>Later</button>
        </div>
      </Dialog>
    );
  }

  const keeping = ask === "keep" || ask === "offcut";
  // Quiet until it's known that there is an offcut to ask about.
  if (ask === "keep" && !data && !problem) return null;
  const title = keeping ? "Keep the offcut?" : data?.kind === "length" ? "Take the bar?" : "Take the sheet?";
  return (
    <Dialog open onClose={onClose} title={title} sheet>
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm text-muted">
          <span className="min-w-0 truncate">
            {batch.machine && `${getMachine(batch.machine)?.name ?? batch.machine} · `}
            <span translate="no" className="font-medium text-fg">{data?.material}</span>
          </span>
          {data && <FindButton placeId={data.locationId} title="Where the stock is" />}
        </div>
        {problem ? <p className="text-sm text-bad">{problem}</p> : !data ? <div className="skeleton h-24 rounded-xl" /> : keeping ? (
          <Keep data={data} taken={open ?? null} suggest={ask === "keep"} pending={pending} onKeep={(kept) => run(() => keepBatchOffcut(batch.id, info.stamp, kept))} onLater={onClose} />
        ) : (
          <Take
            data={data}
            itemId={info.itemId}
            suggest={ask === "take" || !open}
            pending={pending}
            machines={machines}
            onTake={(take, kept) => run(() => takeBatchStock(batch.id, info.stamp, take, kept))}
            onShare={open ? undefined : (sheet) => run(() => shareBatchStock(batch.id, info.stamp, sheet))}
            onNotOurs={ask === "take" ? () => run(() => notOurBatchStock(batch.id, info.stamp)) : undefined}
            onLater={onClose}
          />
        )}
      </div>
    </Dialog>
  );
}

function SameParts({ title, parts }: { title: string; parts: CardPart[] }) {
  if (!parts.length) return null;
  return (
    <div className="space-y-1 text-sm">
      <p className="text-muted">{title}</p>
      <ul className="space-y-0.5">
        {parts.map((p) => (
          <li key={p.id} dir="auto" translate="no" className="truncate font-semibold text-fg">{partTitle(p)}</li>
        ))}
      </ul>
    </div>
  );
}

function Take({
  data,
  itemId,
  suggest,
  pending,
  machines,
  onTake,
  onShare,
  onNotOurs,
  onLater,
}: {
  data: StockWindowData;
  itemId: string;
  suggest: boolean;
  pending: boolean;
  machines: BatchName[];
  onTake: (take: { size: string; count: number }[], kept: string[]) => void;
  onShare?: (sheet: string) => void;
  onNotOurs?: () => void;
  onLater: () => void;
}) {
  const [advice] = useState(() => adviseStock(data, data.shelf)); // nested once, when the shelf has loaded
  const [picked, setPicked] = useState<Record<string, number> | null>(null);
  const take = picked ? data.shelf.filter((p) => picked[p.size] > 0).map((p) => ({ size: p.size, count: picked[p.size] })) : suggest ? advice.take : [];
  const count = (size: string) => take.find((t) => t.size === size)?.count ?? 0;
  const [more, setMore] = useState(false);
  const [sharing, setSharing] = useState(false);
  const showSizes = more || !take.length;
  const bySize = new Map(data.shelf.map((p) => [p.size, p]));
  const chosen = take.map((t) => ({ ...bySize.get(t.size)!, n: t.count }));
  // A bar's rest goes straight back on the rack.
  const bars = data.kind === "length" && data.sized;
  const rest = bars ? offcutsOf(data, chosen.flatMap((p) => Array.from({ length: p.n }, () => p))) : [];
  const [typed, setTyped] = useState<{ key: string; list: Draft[] } | null>(null);
  const key = take.map((t) => `${t.size}:${t.count}`).join(",");
  // Typed lengths belong to the bars they were typed for.
  const kept = typed?.key === key ? typed.list : rest.map(draftOf);
  const keptSizes = sizesOf(kept, "length");
  const step = (size: string, d: number) => setPicked({ ...Object.fromEntries(take.map((t) => [t.size, t.count])), [size]: Math.max(0, Math.min(count(size) + d, bySize.get(size)!.count)) });
  const others = onShare ? data.sheets : [];
  const nameOf = (groupId: string) => {
    const m = machines.find((b) => b.id === groupId)?.machine;
    return m ? (getMachine(m)?.name ?? m) : null;
  };
  return (
    <>
      {!data.shelf.length ? (
        <p className="text-sm font-semibold text-fg">None of it is on the shelf.</p>
      ) : (
        <>
          {chosen.length > 0 && (
            <ul className="space-y-1">
              {chosen.map((p) => (
                <li key={p.size} className="flex flex-wrap items-baseline gap-x-3">
                  <span className="font-mono text-2xl font-bold tabular-nums">{`${p.n} × ${p.label}`}</span>
                  <span className="text-sm text-muted tabular-nums">{`${p.count} on the shelf`}</span>
                </li>
              ))}
            </ul>
          )}
          {suggest && data.unmeasured > 0 && <Warn>{data.unmeasured === 1 ? "1 part wasn't measured: check the size." : `${data.unmeasured} parts weren't measured: check the size.`}</Warn>}
          {suggest && !picked && advice.over > 0 && data.sized && <Warn>{advice.over === 1 ? "The shelf doesn't hold enough: 1 copy has no room." : `The shelf doesn't hold enough: ${advice.over} copies have no room.`}</Warn>}
          {!data.sized && <Warn>Give the item its size in Inventory to get a suggestion here.</Warn>}
          {bars && take.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-sm font-semibold text-fg-2">Goes back on the rack</p>
              <Drafts kind="length" list={kept} onChange={(list) => setTyped({ key, list })} />
            </div>
          )}
          <button
            type="button"
            disabled={pending || !take.length || !keptSizes}
            onClick={() => onTake(take, bars ? keptSizes! : [])}
            className="btn-primary min-h-12 w-full justify-center text-base font-bold active:scale-[0.98]"
          >
            Take it
          </button>
          {showSizes ? (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {data.shelf.map((p) => (
                <li key={p.size} className="flex items-center gap-2 px-3 py-1.5">
                  <span className="min-w-0 flex-1">
                    <span className="font-mono font-semibold tabular-nums">{p.label}</span>
                    {suggest && advice.fits.has(p.size) && (
                      <span className="ml-2 inline-flex items-center gap-0.5 text-xs font-semibold text-ok">
                        <span aria-hidden>✓</span>
                        Fits
                      </span>
                    )}
                    <span className="block text-xs text-muted tabular-nums">{`${p.count} on the shelf`}</span>
                  </span>
                  <button type="button" className={STEP} onClick={() => step(p.size, -1)} disabled={!count(p.size)} aria-label={`One ${p.label} fewer`}>−</button>
                  <span className="w-6 text-center font-mono font-bold tabular-nums">{count(p.size)}</span>
                  <button type="button" className={STEP} onClick={() => step(p.size, 1)} disabled={count(p.size) >= p.count} aria-label={`One ${p.label} more`}>+</button>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {!showSizes && data.shelf.length > 0 && <button type="button" className={LINK} onClick={() => setMore(true)}>Other size</button>}
        {others.length > 0 && <button type="button" className={LINK} aria-expanded={sharing} onClick={() => setSharing(!sharing)}>Same sheet as another batch</button>}
        {onNotOurs && <button type="button" className={LINK} disabled={pending} onClick={onNotOurs}>Not from our shelf</button>}
        <OutButton itemId={itemId} left={data.shelf.reduce((n, p) => n + p.count, 0)} className={LINK} onDone={onLater} />
        <button type="button" className={LINK} onClick={onLater}>Later</button>
      </div>
      {sharing && (
        <ul className="space-y-1.5">
          {others.map((s) => (
            <li key={s.id}>
              <button type="button" disabled={pending} onClick={() => onShare!(s.id)} className="btn min-h-11 w-full justify-between gap-3 text-left active:scale-[0.98]">
                <span className="font-mono font-semibold tabular-nums">{s.label}</span>
                <span className="min-w-0 truncate text-xs text-muted">
                  {nameOf(s.groupId)}
                  {s.by && <span translate="no">{` · ${s.by}`}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Keep({ data, taken, suggest, pending, onKeep, onLater }: { data: StockWindowData; taken: StockLine | null; suggest: boolean; pending: boolean; onKeep: (kept: string[]) => void; onLater: () => void }) {
  const [list, setList] = useState<Draft[]>(() => {
    const found = suggest && !data.unmeasured ? offcutsOf(data, data.taken).map(draftOf) : [];
    return found.length ? found : [["", ""]];
  });
  const sizes = sizesOf(list, data.kind);
  return (
    <>
      {taken && (
        <p className="text-sm text-muted">
          <span className="font-mono font-semibold text-fg tabular-nums">{pieces(taken.taken)}</span> taken
          {taken.by && <> by <span translate="no">{taken.by}</span></>}
        </p>
      )}
      {data.sized ? (
        <>
          <Drafts kind={data.kind} list={list} onChange={setList} />
          <button type="button" disabled={pending || !sizes?.length} onClick={() => onKeep(sizes!)} className="btn-primary min-h-12 w-full justify-center text-base font-bold active:scale-[0.98]">
            Keep it
          </button>
        </>
      ) : (
        <Warn>Give the item its size in Inventory first, so an offcut can be counted.</Warn>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {suggest && <button type="button" className={LINK} disabled={pending} onClick={() => onKeep([])}>Nothing left</button>}
        <button type="button" className={LINK} onClick={onLater}>Later</button>
      </div>
    </>
  );
}

// ---------- the offcut inside the Done window ----------

// After "All made" the offcut is answered in the same window as where the parts go (Harel, 2026-12-30:
// one window, not three in a row). The answer is sent with the window's Confirm: `keep` (empty =
// nothing left), or `later`, when the card's own button still asks. `asked` false: it never showed
// (still loading, or the shelf didn't load), so the page's own question may still come. Null while a
// size is half typed.
export type OffcutAnswer = { keep: string[] } | { later: true; asked: boolean } | null;
type OffcutPick = "keep" | "nothing" | "later";

export function OffcutChoice({ batchId, info, onAnswer }: { batchId: string; info: BatchStockInfo; onAnswer: (answer: OffcutAnswer) => void }) {
  const [data, setData] = useState<StockWindowData | null>(null);
  const [problem, setProblem] = useState(false);
  const [pick, setPick] = useState<OffcutPick>("later");
  const [list, setList] = useState<Draft[]>([["", ""]]);
  const taken = info.lines.find((l) => l.open && l.answer === "taken") ?? null;
  const loaded = useEffectEvent((d: StockWindowData) => {
    const found = !d.unmeasured ? offcutsOf(d, d.taken).map(draftOf) : [];
    if (found.length) setList(found);
    // As "Keep the offcut?" suggests it: what's found is kept, nothing found on measured parts is nothing left.
    setPick(found.length ? "keep" : d.sized && !d.unmeasured && d.parts.length ? "nothing" : "later");
    setData(d);
  });
  useEffect(() => {
    let live = true;
    fetch(`/api/groups/${batchId}/stock`)
      .then(async (res) => {
        const body = await res.json();
        if (!live) return;
        if (res.ok) loaded(body as StockWindowData);
        else setProblem(true);
      })
      .catch(() => live && setProblem(true));
    return () => {
      live = false;
    };
  }, [batchId]);
  const sizes = data ? sizesOf(list, data.kind) : null;
  const answer: OffcutAnswer = !data ? { later: true, asked: false } : !data.sized || pick === "later" ? { later: true, asked: true } : pick === "nothing" ? { keep: [] } : sizes?.length ? { keep: sizes } : null;
  const said = JSON.stringify(answer);
  const tell = useEffectEvent(() => onAnswer(answer));
  useEffect(() => {
    tell();
  }, [said]);
  if (problem) return null;
  const choice = (value: OffcutPick, label: string) => (
    <button type="button" aria-pressed={pick === value} onClick={() => setPick(value)} className={`${pick === value ? "btn-primary" : "btn"} min-h-11 flex-1 justify-center px-2 text-sm font-bold active:scale-[0.98]`}>
      {label}
    </button>
  );
  return (
    <section className="space-y-3 rounded-xl border border-line p-3">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 font-semibold">Keep the offcut?</h3>
        {data && <FindButton placeId={data.locationId} title="Where the stock is" />}
      </div>
      {taken && (
        <p className="text-sm text-muted">
          <span className="font-mono font-semibold text-fg tabular-nums">{pieces(taken.taken)}</span> taken
          {data?.material && <> · <span translate="no">{data.material}</span></>}
        </p>
      )}
      {!data ? (
        <div className="skeleton h-11 rounded-xl" />
      ) : !data.sized ? (
        <Warn>Give the item its size in Inventory first, so an offcut can be counted.</Warn>
      ) : (
        <>
          <div className="flex gap-1.5">
            {choice("keep", "Keep it")}
            {choice("nothing", "Nothing left")}
            {choice("later", "Later")}
          </div>
          {pick === "keep" && <Drafts kind={data.kind} list={list} onChange={setList} />}
        </>
      )}
    </section>
  );
}

// ---------- typed sizes ----------

type Draft = [string, string]; // a plate's two sides, or a bar's length and ""
const draftOf = (size: string): Draft => {
  const [x, y = ""] = size.slice(1).split("x");
  return [x, y];
};
// The size keys of what's typed; null while one is half typed. An empty row is left out.
function sizesOf(list: Draft[], kind: "plate" | "length"): string[] | null {
  const full = list.filter(([a, b]) => a.trim() || b.trim());
  const ok = (t: string) => /^[1-9]\d{0,4}$/.test(t.trim());
  if (full.some(([a, b]) => !ok(a) || (kind === "plate" && !ok(b)))) return null;
  return full.map(([a, b]) => (kind === "plate" ? `p${a.trim()}x${b.trim()}` : `m${a.trim()}`));
}

function Drafts({ kind, list, onChange }: { kind: "plate" | "length"; list: Draft[]; onChange: (list: Draft[]) => void }) {
  const set = (i: number, at: 0 | 1, text: string) => onChange(list.map((d, j) => (j === i ? (at ? [d[0], text] : [text, d[1]]) : d)));
  const box = (i: number, at: 0 | 1, label: string) => (
    <input
      value={list[i][at]}
      onChange={(e) => set(i, at, e.target.value)}
      inputMode="numeric"
      aria-label={label}
      className="min-h-11 w-24 rounded-lg border border-line-strong bg-surface text-center font-mono text-xl font-bold tabular-nums outline-none focus:border-sky-400"
    />
  );
  return (
    <div className="space-y-2">
      {list.map((_, i) => (
        <div key={i} className="flex items-center gap-2">
          {box(i, 0, kind === "plate" ? "Width" : "Length")}
          {kind === "plate" && <span className="text-muted">×</span>}
          {kind === "plate" && box(i, 1, "Height")}
          <span className="text-sm text-muted">mm</span>
          {(kind === "length" || list.length > 1) && (
            <button type="button" aria-label="Remove this piece" onClick={() => onChange(list.filter((_, j) => j !== i))} className="press ml-auto flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-fg pointer-coarse:h-11 pointer-coarse:w-11">
              ✕
            </button>
          )}
        </div>
      ))}
      <button type="button" className={LINK} onClick={() => onChange([...list, ["", ""]])}>
        Add another
      </button>
    </div>
  );
}

const Warn = ({ children }: { children: React.ReactNode }) => <p className="text-sm font-semibold text-warn">{children}</p>;

// ---------- the open batch's line ----------

export function BatchStockLines({ batch, info, onAsk }: { batch: BatchName; info: BatchStockInfo; onAsk: (ask: StockAsk) => void }) {
  const [pending, start] = useTransition();
  if (!info.lines.length) return null;
  const undo = async (l: StockLine) => {
    const yes = l.answer === "not_ours" || l.shared || (await askConfirm({ title: `Put ${pieces(l.taken)} back?`, body: l.kept.length ? "The offcut it left comes off the shelf again." : "It goes back on the shelf.", confirm: "Put it back" }));
    if (!yes) return;
    start(async () => {
      const r = await safeAction(() => undoBatchStock(batch.id, info.stamp, l.id));
      if (r.error) toast(r.error, true);
    });
  };
  const btn = "press rounded-md border border-line-strong px-2 py-1 text-xs font-semibold text-fg-2 hover:border-accent hover:text-accent active:scale-[0.98] disabled:opacity-50 pointer-coarse:min-h-10 pointer-coarse:px-3";
  return (
    <ul className="space-y-1.5 text-xs">
      {info.lines.map((l) => (
        <li key={l.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Icon name="layers" className="h-3.5 w-3.5 shrink-0 text-muted" />
          {l.answer === "not_ours" ? (
            <span className="font-semibold text-fg">Not from our shelf</span>
          ) : (
            <>
              <span className="font-semibold text-fg tabular-nums">{`${pieces(l.taken)} taken`}</span>
              {l.shared && <span className="text-muted">shared with another batch</span>}
              {l.kept.length > 0 && <span className="font-semibold text-ok tabular-nums">{`${l.kept.join(" + ")} kept`}</span>}
            </>
          )}
          {l.by && <span translate="no" className="text-muted">{l.by}</span>}
          <span className="ml-auto flex gap-1.5">
            {l.plate && !l.open && !l.shared && !l.kept.length && l.answer === "taken" && l.id === info.lines.at(-1)!.id && (
              <button type="button" className={btn} onClick={() => onAsk("offcut")}>Keep an offcut</button>
            )}
            <button type="button" className={btn} disabled={pending} onClick={() => void undo(l)}>Undo</button>
          </span>
        </li>
      ))}
      <li>
        <button type="button" className={btn} onClick={() => onAsk("another")}>Take another</button>
      </li>
    </ul>
  );
}
