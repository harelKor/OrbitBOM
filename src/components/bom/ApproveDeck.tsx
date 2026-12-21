"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { approveParts, rejectParts, type PartReviewState } from "@/app/(app)/robots/[robotId]/review/actions";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { read } from "@/lib/reads";
import { markDecided, markWaiting, useWaitingParts } from "./CardSuggest";
import { openPartWindow } from "./PartDetailsHost";
import { formatReviewValue, reviewFieldLabel } from "./reviewFormat";
import { partTitle, type CardPart } from "./types";

// The toolbar's glowing Approve (Harel, 2026-12-21): shows while any part on the page has a
// suggestion waiting, and opens the deck: the page blurs behind, the suggested parts come off a
// stack one at a time, big, each with its changed setup as "old → new". Swipe (or drag) right to
// approve, left to reject, like a dating app; ← / → on a keyboard. A tap on the card opens the
// part's window to edit it first. Back brings the last card back to decide again (Harel,
// 2026-12-21): the newest KEEP decisions stay in this browser until the deck closes, so taking one
// back touches nothing on the server; older ones go in batches as the deck moves on.

type State = NonNullable<PartReviewState>;
type Decision = "approve" | "reject";

const FLY_MS = 230;
const THRESHOLD = 110; // px past which a released drag decides
const FLICK = 0.6; // px/ms: a quick flick decides from less
const KEEP = 10; // decisions Back can take back; older ones are sent

export function ApproveButton({ parts }: { parts: CardPart[] }) {
  const waiting = useWaitingParts(parts);
  const [open, setOpen] = useState<string[] | null>(null);
  if (!waiting.length && !open) return null;
  return (
    <>
      {waiting.length > 0 && (
        <button
          type="button"
          onClick={() => setOpen(waiting.map((p) => p.id))}
          title="Go through the suggested parts: swipe right to approve, left to reject"
          className="approve-glow press inline-flex items-center gap-1.5 rounded-full border border-emerald-400 bg-emerald-500 px-3.5 py-1.5 text-sm font-semibold text-white active:scale-[0.98] pointer-coarse:min-h-9"
        >
          <CheckIcon className="h-4 w-4" />
          Approve
          <span className="rounded-full bg-white/25 px-1.5 text-xs tabular-nums">{waiting.length}</span>
        </button>
      )}
      {open && <ApproveDeck ids={open} parts={parts} onClose={() => setOpen(null)} />}
    </>
  );
}

function ApproveDeck({ ids, parts, onClose }: { ids: string[]; parts: CardPart[]; onClose: () => void }) {
  const byId = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const [states, setStates] = useState<Record<string, State> | null>(null);
  const [done, setDone] = useState<Record<string, Decision>>({});
  const [flying, setFlying] = useState<{ id: string; dir: 1 | -1 } | null>(null);
  // The deck, in the page's order as it opened: a part still waiting and not decided here. One
  // approved in its window (Edit) drops out by itself.
  const live = useWaitingParts(useMemo(() => ids.flatMap((id) => byId.get(id) ?? []), [ids, byId]));
  const queue = live.filter((p) => !done[p.id] && p.id !== flying?.id);
  const top = queue[0];
  const decided = Object.values(done);

  useEffect(() => {
    let cancelled = false;
    read("partReviewStates", ids.join(","))
      .then((s) => !cancelled && setStates(s))
      .catch(() => !cancelled && setStates({}));
    return () => {
      cancelled = true;
    };
  }, [ids]);
  // Edited in its window: read what still waits for it again.
  const topVersion = top?.lastModifiedAt.getTime();
  const firstRead = useRef(true);
  useEffect(() => {
    if (!top || topVersion === undefined) return;
    if (firstRead.current) return void (firstRead.current = false);
    read("partReviewStates", top.id).then((s) => setStates((all) => ({ ...all, ...s }))).catch(() => {});
  }, [top?.id, topVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  // Decisions not sent yet, oldest first: Back takes the newest one back. Past KEEP the oldest are
  // sent, one call each for approve and reject; the rest when the deck closes (or the tab goes).
  const [returning, setReturning] = useState<{ id: string; dir: 1 | -1 } | null>(null);
  const unsent = useRef<{ id: string; d: Decision }[]>([]);
  const [backable, setBackable] = useState(0);
  const send = useCallback(async (list: { id: string; d: Decision }[]) => {
    const approve = list.filter((x) => x.d === "approve").map((x) => x.id);
    const reject = list.filter((x) => x.d === "reject").map((x) => x.id);
    try {
      if (approve.length) {
        const r = await approveParts(approve);
        if (r.error) toast(r.error, true);
      }
      if (reject.length) {
        const r = await rejectParts(reject);
        if (r.error) toast(r.error, true);
        else if (r.message) toast(r.message);
      }
    } catch (err) {
      toast(`Couldn't save: ${(err as Error).message}`, true);
    }
  }, []);
  const flush = useCallback(() => {
    const list = unsent.current;
    unsent.current = [];
    setBackable(0);
    if (list.length) void send(list);
  }, [send]);
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);

  const decide = useCallback(
    (id: string, d: Decision) => {
      setFlying({ id, dir: d === "approve" ? 1 : -1 });
      setReturning(null);
      setDone((all) => ({ ...all, [id]: d }));
      markDecided([id]);
      unsent.current = [...unsent.current, { id, d }];
      if (unsent.current.length > KEEP) void send(unsent.current.splice(0, unsent.current.length - KEEP));
      setBackable(unsent.current.length);
      setTimeout(() => setFlying((f) => (f?.id === id ? null : f)), FLY_MS);
    },
    [send],
  );

  // Back: the last card decided comes back in from the side it went, to decide again.
  const back = useCallback(() => {
    const last = unsent.current.at(-1);
    if (!last) return;
    unsent.current = unsent.current.slice(0, -1);
    setBackable(unsent.current.length);
    setFlying((f) => (f?.id === last.id ? null : f));
    setDone(({ [last.id]: _, ...rest }) => rest); // eslint-disable-line @typescript-eslint/no-unused-vars
    markWaiting(last.id);
    setReturning({ id: last.id, dir: last.d === "approve" ? 1 : -1 });
  }, []);

  const close = useCallback(() => {
    flush();
    onClose();
  }, [flush, onClose]);

  // Keyboard: → approve, ← reject, E edit, Esc close (a part window open on top keeps its keys).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") return close();
      // Back: Backspace, or Ctrl / ⌘ + Z.
      if (e.key === "Backspace" || ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z"))) {
        e.preventDefault();
        return back();
      }
      if (!top) return;
      if (e.key === "ArrowRight") decide(top.id, "approve");
      else if (e.key === "ArrowLeft") decide(top.id, "reject");
      else if (e.key === "e" || e.key === "E") void openPartWindow(top.id);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [top, decide, close, back]);
  // The page behind doesn't scroll.
  useEffect(() => {
    const html = document.documentElement;
    const was = html.style.overflow;
    html.style.overflow = "hidden";
    return () => void (html.style.overflow = was);
  }, []);

  const flyingPart = flying ? byId.get(flying.id) : undefined;
  const approved = decided.filter((d) => d === "approve").length;
  const total = ids.length;
  const [drag, setDrag] = useState(0); // the top card's x while dragged, for the cards behind

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col items-center bg-black/45 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-md" role="dialog" aria-modal aria-label="Approve suggestions">
      <div className="flex w-full max-w-md items-center gap-3 text-white">
        <span className="text-lg font-semibold tabular-nums">{top ? `${Math.min(decided.length + 1, total)} / ${total}` : `${total} / ${total}`}</span>
        <span className="text-sm text-white/70 tabular-nums">
          {approved} approved · {decided.length - approved} rejected
        </span>
        <button type="button" onClick={close} aria-label="Close" className="press ml-auto flex h-11 w-11 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 active:scale-[0.98]">
          <Icon name="close" className="h-5 w-5" />
        </button>
      </div>

      <div className="relative my-3 w-full max-w-md flex-1">
        {!states ? (
          <div className="flex h-full items-center justify-center text-lg text-white/80">Loading…</div>
        ) : !top && !flying ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-center text-white">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500 shadow-[0_0_40px_rgba(16,185,129,0.6)]">
              <CheckIcon className="h-10 w-10" />
            </span>
            <p className="text-2xl font-bold">All done</p>
            <p className="text-lg text-white/80 tabular-nums">
              {approved} approved · {decided.length - approved} rejected
            </p>
            <div className="mt-2 flex items-center gap-3">
              {backable > 0 && (
                <button type="button" onClick={back} className="press inline-flex items-center gap-2 rounded-full border-2 border-white/60 px-6 py-3 text-lg font-semibold text-white hover:bg-white/10 active:scale-[0.98]">
                  <Icon name="undo" className="h-5 w-5" />
                  Back
                </button>
              )}
              <button type="button" autoFocus onClick={close} className="press rounded-full bg-white px-8 py-3 text-lg font-semibold text-black active:scale-[0.98]">
                Close
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Behind: the next two, smaller and lower, coming forward as the top card leaves. */}
            {queue
              .slice(1, 3)
              .reverse()
              .map((p) => {
                const k = queue.indexOf(p);
                const lift = Math.min(1, Math.abs(drag) / THRESHOLD);
                const depth = k - (k === 1 ? lift : 0);
                return (
                  <DeckCard
                    key={p.id}
                    part={p}
                    state={states[p.id]}
                    style={{ transform: `translateY(${depth * 22}px) scale(${1 - depth * 0.06})`, transformOrigin: "50% 100%", opacity: 1 - depth * 0.2, transition: drag ? "none" : "transform 200ms ease-out" }}
                    behind
                  />
                );
              })}
            {top && <TopCard key={top.id} part={top} state={states[top.id]} onDecide={(d) => decide(top.id, d)} onDrag={setDrag} enterFrom={returning?.id === top.id ? returning.dir : undefined} />}
            {flying && flyingPart && <DeckCard key={`fly-${flying.id}`} part={flyingPart} state={states[flying.id]} fly={flying.dir} />}
          </>
        )}
      </div>

      {top && states && (
        <div className="flex w-full max-w-md items-center justify-center gap-5">
          <button
            type="button"
            onClick={back}
            disabled={!backable}
            aria-label="Back"
            title="Back (Backspace): the last card again, to decide again"
            className="press flex h-13 w-13 items-center justify-center rounded-full border-2 border-amber-300 bg-surface text-amber-500 shadow-lg hover:bg-amber-400 hover:text-white active:scale-[0.95] disabled:pointer-events-none disabled:opacity-35"
          >
            <Icon name="undo" className="h-6 w-6" />
          </button>
          <button
            type="button"
            onClick={() => decide(top.id, "reject")}
            aria-label="Reject"
            title="Reject (←): put the old values back"
            className="press flex h-18 w-18 items-center justify-center rounded-full border-2 border-rose-400 bg-surface text-rose-500 shadow-lg hover:bg-rose-500 hover:text-white active:scale-[0.95]"
          >
            <Icon name="close" className="h-9 w-9" />
          </button>
          <button
            type="button"
            onClick={() => void openPartWindow(top.id)}
            aria-label="Edit the part"
            title="Edit (E): open the part's window"
            className="press flex h-13 w-13 items-center justify-center rounded-full border-2 border-white/60 bg-surface text-fg-2 shadow-lg hover:bg-raised active:scale-[0.95]"
          >
            <Icon name="pencil" className="h-6 w-6" />
          </button>
          <button
            type="button"
            onClick={() => decide(top.id, "approve")}
            aria-label="Approve"
            title="Approve (→): keep the suggested values"
            className="press flex h-18 w-18 items-center justify-center rounded-full border-2 border-emerald-400 bg-surface text-emerald-500 shadow-lg hover:bg-emerald-500 hover:text-white active:scale-[0.95]"
          >
            <CheckIcon className="h-9 w-9" />
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}

// The card on top: follows the finger or mouse, tilting, with APPROVE / REJECT showing as it goes.
// Let go past the line (or flicked) and it decides; short of it, it springs back. A tap, with no
// drag, opens the part's window.
function TopCard({ part, state, onDecide, onDrag, enterFrom }: { part: CardPart; state?: State; onDecide: (d: Decision) => void; onDrag: (x: number) => void; enterFrom?: 1 | -1 }) {
  // Brought back by Back: starts off the side it left by, then slides in.
  const [pos, setPos] = useState<{ x: number; y: number; held: boolean }>(() => ({ x: enterFrom ? enterFrom * 700 : 0, y: 0, held: !!enterFrom }));
  useEffect(() => {
    if (!enterFrom) return;
    const f = requestAnimationFrame(() => requestAnimationFrame(() => setPos({ x: 0, y: 0, held: false })));
    return () => cancelAnimationFrame(f);
  }, [enterFrom]);
  const start = useRef<{ x: number; y: number; id: number; last: { x: number; t: number }[] } | null>(null);
  const moved = useRef(false);
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, last: [{ x: e.clientX, t: e.timeStamp }] };
    moved.current = false;
    setPos({ x: 0, y: 0, held: true });
  };
  const move = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x;
    const y = e.clientY - s.y;
    if (Math.hypot(x, y) > 6) moved.current = true;
    s.last = [...s.last.filter((p) => e.timeStamp - p.t < 100), { x: e.clientX, t: e.timeStamp }];
    setPos({ x, y, held: true });
    onDrag(x);
  };
  const up = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    start.current = null;
    const first = s.last[0];
    const speed = first && e.timeStamp > first.t ? (e.clientX - first.x) / (e.timeStamp - first.t) : 0;
    const x = e.clientX - s.x;
    onDrag(0);
    if (!moved.current) {
      setPos({ x: 0, y: 0, held: false });
      void openPartWindow(part.id);
      return;
    }
    if (Math.abs(x) > THRESHOLD || (Math.abs(speed) > FLICK && Math.abs(x) > 30 && Math.sign(speed) === Math.sign(x))) onDecide(x > 0 ? "approve" : "reject");
    else setPos({ x: 0, y: 0, held: false });
  };
  const p = Math.max(-1, Math.min(1, pos.x / THRESHOLD));
  return (
    <DeckCard
      part={part}
      state={state}
      lean={p}
      style={{
        transform: `translate(${pos.x}px, ${pos.y * 0.25}px) rotate(${pos.x / 18}deg)`,
        transition: pos.held ? "none" : "transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)",
        touchAction: "none",
        cursor: pos.held ? "grabbing" : "grab",
      }}
      handlers={{ onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up }}
    />
  );
}

function DeckCard({
  part,
  state,
  style,
  behind = false,
  fly,
  lean = 0,
  handlers,
}: {
  part: CardPart;
  state?: State;
  style?: React.CSSProperties;
  behind?: boolean;
  fly?: 1 | -1;
  lean?: number;
  handlers?: React.HTMLAttributes<HTMLDivElement>;
}) {
  // Leaving: off the side it was sent, turning, in FLY_MS.
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!fly) return;
    const f = requestAnimationFrame(() => setGone(true));
    return () => cancelAnimationFrame(f);
  }, [fly]);
  const flyStyle: React.CSSProperties | undefined = fly
    ? { transform: gone ? `translate(${fly * 130}vw, 40px) rotate(${fly * 28}deg)` : "none", transition: `transform ${FLY_MS}ms ease-in`, pointerEvents: "none" }
    : undefined;
  const rows = state ? changeRows(state) : [];
  const shownLean = fly ? fly : lean;
  return (
    <div
      {...handlers}
      style={{ ...style, ...flyStyle }}
      className={`absolute inset-x-0 top-0 bottom-12 flex select-none flex-col overflow-hidden rounded-3xl border border-line-strong bg-surface shadow-[0_24px_60px_-20px_rgba(0,0,0,0.6)] ${behind ? "pointer-events-none" : ""}`}
    >
      <div className="thumb-well thumb-made relative flex h-[34%] min-h-28 shrink-0 items-center justify-center">
        {part.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable
          <img src={part.thumbUrl} alt="" draggable={false} className="thumb-edge h-full w-full object-contain p-4" />
        ) : (
          <span className="text-sm text-muted">{part.isManual ? "Manual part" : "No picture yet"}</span>
        )}
        {!behind && (
          <>
            <span
              style={{ opacity: Math.max(0, shownLean) }}
              className="absolute top-4 left-4 -rotate-12 rounded-xl border-4 border-emerald-500 px-3 py-1 text-3xl font-black tracking-wide text-emerald-500"
            >
              APPROVE
            </span>
            <span
              style={{ opacity: Math.max(0, -shownLean) }}
              className="absolute top-4 right-4 rotate-12 rounded-xl border-4 border-rose-500 px-3 py-1 text-3xl font-black tracking-wide text-rose-500"
            >
              REJECT
            </span>
          </>
        )}
        <span className="absolute right-3 bottom-3 rounded-full bg-black/60 px-2.5 py-0.5 text-base font-bold text-white tabular-nums">×{part.quantity}</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 sm:p-5">
        <div className="min-w-0">
          <h2 className="truncate text-2xl leading-tight font-bold sm:text-3xl">{partTitle(part)}</h2>
          {part.systemName && <p className="truncate text-sm text-muted">{part.systemName}</p>}
        </div>
        {!state ? (
          <p className="text-lg text-muted">Nothing waits for this part any more.</p>
        ) : (
          <dl className="min-h-0 space-y-2.5 overflow-y-auto">
            {rows.map((r) => (
              <div key={r.label}>
                <dt className="text-xs font-semibold tracking-wide text-subtle uppercase">{r.label}</dt>
                <dd className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-base text-muted line-through decoration-rose-400/80">{r.from}</span>
                  <span className="text-lg text-muted">→</span>
                  <span className="rounded-lg bg-sky-500/10 px-2 py-0.5 text-xl font-bold text-fg ring-2 ring-sky-400/70 shadow-[0_0_14px_rgba(56,189,248,0.35)]">{r.to}</span>
                </dd>
              </div>
            ))}
            {state.reason && <p className="text-sm text-muted">{state.reason}</p>}
          </dl>
        )}
      </div>
    </div>
  );
}

// The fields a suggestion changes, as "old → new" (the part window's rows, big).
function changeRows(state: State): { label: string; from: string; to: string }[] {
  const rows = Object.entries(state.changes)
    .filter(([field]) => field !== "inventoryItemId" || !state.pendingItem)
    .map(([field, c]) => ({ label: reviewFieldLabel(field), from: formatReviewValue(field, c.from, state.itemNames), to: formatReviewValue(field, c.to, state.itemNames) }));
  if (state.pendingItem) rows.push({ label: "Inventory item", from: formatReviewValue("inventoryItemId", state.changes.inventoryItemId?.from ?? null, state.itemNames), to: state.pendingItem });
  return rows;
}
