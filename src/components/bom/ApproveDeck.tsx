"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { approveParts, editSuggestion, rejectParts, rejectSuggestionFields, type PartReviewState } from "@/app/(app)/robots/[robotId]/review/actions";
import { COTS_PROCESS, machineName } from "@/config/machines";
import type { PartChanges } from "@/lib/parts/changes";
import { useMaterials } from "@/components/shell/MaterialColors";
import { useCan } from "@/components/shell/ModeContext";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { read } from "@/lib/reads";
import { markDecided, markWaiting, useWaitingParts } from "./CardSuggest";
import { PartStage, type StageView } from "@/components/dashboard/PartStage";
import { ChangedDot, DrawingPreview, drawingButtonLabel, OutdatedDot } from "@/components/drawing/DrawingPreview";
import { DrawingAction } from "./PartDetails";
import { useBom } from "./BomContext";
import { openPartWindow } from "./PartDetailsHost";
import { freeMaterial, machineOptions, materialOptions, materialValue, pickMaterial, TYPE_OPTIONS } from "./options";
import { OptionList, Popover, type Option } from "./Popover";
import { formatReviewValue, reviewFieldLabel } from "./reviewFormat";
import { ownerPartId, partTitle, type CardPart } from "./types";

// The toolbar's glowing Approve (Harel, 2026-12-21): shows while any part on the page has a
// suggestion waiting, and opens the deck: the page blurs behind, the suggested parts come off a
// stack one at a time, big, each with its changed setup as "old → new". Swipe (or drag) right to
// approve, left to reject, like a dating app; ← / → on a keyboard. A tap on the card opens the
// part's window to edit it first; a tap on its picture opens its 3D view straight away (Harel,
// 2026-12-22). Back brings the last card back to decide again (Harel,
// 2026-12-21): the newest KEEP decisions stay in this browser until the deck closes, so taking one
// back touches nothing on the server; older ones go in batches as the deck moves on.
// Skip (Harel, 2026-12-24) sets the card aside undecided: its suggestion is left as it is and waits
// for the next time the deck opens.
// The top card's suggested values are edited in place (Harel, 2026-12-21): a tap on one opens its
// picker, and the ✕ at a row's end puts just that field back as it was. Both save at once (the
// part changes, the suggestion follows), so the card shows what Approve will keep.

type State = NonNullable<PartReviewState>;
type Decision = "approve" | "reject" | "skip";
// The way a card leaves (and Back brings it in from): approve right, reject left, skip up.
type Dir = 1 | -1 | 0;
const DIR: Record<Decision, Dir> = { approve: 1, reject: -1, skip: 0 };

// A decided card slides off at once, over FLY_MS, wearing its APPROVED / REJECTED stamp: no hold
// before it, the stamp is read as it slides (Harel, 2026-12-23). The next card is usable at once.
const FLY_MS = 480;
const THRESHOLD = 80; // px past which a released drag decides; the stamp is solid from there
const SLOP = 8; // px a finger may wander and still be a tap
const FLICK = 0.6; // px/ms: a quick flick decides from less
const KEEP = 10; // decisions Back can take back; older ones are sent

const READ_AT_ONCE = 200;
// Loaded by ApproveButton.tsx when it's first needed.
export function ApproveDeck({ ids, parts, onClose }: { ids: string[]; parts: CardPart[]; onClose: () => void }) {
  const byId = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const [states, setStates] = useState<Record<string, State> | null>(null);
  const [done, setDone] = useState<Record<string, Decision>>({});
  // `from`: where a dragged card was let go, so it leaves from there instead of the middle.
  const [flying, setFlying] = useState<{ id: string; dir: Dir; from?: Drop }[]>([]);
  // The deck, in the page's order as it opened: a part still waiting and not decided here. One
  // approved in its window (Edit) drops out by itself.
  const live = useWaitingParts(useMemo(() => ids.flatMap((id) => byId.get(id) ?? []), [ids, byId]));
  const queue = live.filter((p) => !done[p.id]);
  const top = queue[0];
  const decided = Object.values(done);

  useEffect(() => {
    let cancelled = false;
    // The ids travel in the address, and Node refuses a request whose address and cookies pass 16 KB
    // (about 330 parts), so a big deck reads in groups.
    const groups = Array.from({ length: Math.ceil(ids.length / READ_AT_ONCE) }, (_, i) => ids.slice(i * READ_AT_ONCE, (i + 1) * READ_AT_ONCE));
    Promise.all(groups.map((g) => read("partReviewStates", g.join(","))))
      .then((all) => !cancelled && setStates(Object.assign({}, ...all)))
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
  const [returning, setReturning] = useState<{ id: string; dir: Dir } | null>(null);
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
    void send(list);
  }, [send]);
  useEffect(() => {
    // The page is going away and would take a server action's request with it.
    const leave = () => {
      const list = unsent.current.filter((x) => x.d !== "skip");
      if (!list.length) return;
      unsent.current = [];
      setBackable(0);
      const of = (d: Decision) => list.filter((x) => x.d === d).map((x) => x.id);
      void fetch("/api/parts/decisions", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve: of("approve"), reject: of("reject") }) }).catch(() => {});
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      flush();
    };
  }, [flush]);

  const decide = useCallback(
    (id: string, d: Decision, from?: Drop) => {
      setFlying((f) => [...f.filter((c) => c.id !== id), { id, dir: DIR[d], from }]);
      setReturning(null);
      setDone((all) => ({ ...all, [id]: d }));
      if (d !== "skip") markDecided([id]);
      unsent.current = [...unsent.current, { id, d }];
      if (unsent.current.length > KEEP) void send(unsent.current.splice(0, unsent.current.length - KEEP));
      setBackable(unsent.current.length);
    },
    [send],
  );

  // Back: the last card decided or skipped comes back in from the side it went, to decide again.
  const back = useCallback(() => {
    const last = unsent.current.at(-1);
    if (!last) return;
    unsent.current = unsent.current.slice(0, -1);
    setBackable(unsent.current.length);
    setFlying((f) => f.filter((c) => c.id !== last.id));
    setDone(({ [last.id]: _, ...rest }) => rest); // eslint-disable-line @typescript-eslint/no-unused-vars
    if (last.d !== "skip") markWaiting(last.id);
    setReturning({ id: last.id, dir: DIR[last.d] });
  }, []);

  // The card's own edits, saved now (not with the decisions): the page refreshes with the part,
  // and the card reads its suggestion again.
  const [saving, setSaving] = useState<string | null>(null);
  const edits = useMemo(() => {
    const run = async (key: string, call: () => Promise<{ error?: string }>) => {
      setSaving(key);
      try {
        const r = await call();
        if (r.error) toast(r.error, true);
      } catch (err) {
        toast(`Couldn't save: ${(err as Error).message}`, true);
      } finally {
        setSaving(null);
      }
    };
    return {
      save: (partId: string, key: string, changes: PartChanges) => run(key, () => editSuggestion(partId, changes)),
      reset: (partId: string, key: string, fields: string[]) => run(key, () => rejectSuggestionFields(partId, fields)),
    };
  }, []);

  const close = useCallback(() => {
    flush();
    onClose();
  }, [flush, onClose]);

  // Keyboard: → approve, ← reject, S skip, E edit, Esc close (a part window open on top keeps its keys).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      // A picker open on the card keeps its keys (its Escape closes only it).
      if (e.defaultPrevented || (e.target as HTMLElement | null)?.closest?.("input, textarea, select") || document.querySelector('[aria-haspopup="dialog"][aria-expanded="true"]')) return;
      if (e.key === "Escape") return close();
      // Back: Backspace, or Ctrl / ⌘ + Z.
      if (e.key === "Backspace" || ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z"))) {
        e.preventDefault();
        return back();
      }
      if (!top) return;
      if (e.key === "ArrowRight") decide(top.id, "approve");
      else if (e.key === "ArrowLeft") decide(top.id, "reject");
      else if ((e.key === "s" || e.key === "S") && !e.ctrlKey && !e.metaKey) decide(top.id, "skip");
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

  const landed = useCallback((id: string) => setFlying((f) => f.filter((c) => c.id !== id)), []);
  const approved = decided.filter((d) => d === "approve").length;
  const skipped = decided.filter((d) => d === "skip").length;
  const rejected = decided.length - approved - skipped;
  const total = ids.length;
  // The part's 3D window, opened from its card's picture. A <dialog> of its own, outside the card,
  // so turning the part doesn't drag the card; the deck's keys wait while it's open.
  const { robotId } = useBom();
  const [stage, setStage] = useState<{ part: CardPart; view: StageView } | null>(null);

  return createPortal(
    <div data-no-swipe="" className="fixed inset-0 z-50 flex touch-none flex-col items-center bg-black/45 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-md" role="dialog" aria-modal aria-label="Approve suggestions">
      <div className="flex w-full max-w-md items-center gap-3 text-white">
        <span className="text-lg font-semibold whitespace-nowrap tabular-nums">{top ? `${Math.min(decided.length + 1, total)} / ${total}` : `${total} / ${total}`}</span>
        <span className="text-sm text-white/70 tabular-nums">
          {approved} approved · {rejected} rejected
          {skipped > 0 && <span className="whitespace-nowrap">{` · ${skipped} skipped`}</span>}
        </span>
        <button type="button" onClick={close} aria-label="Close" className="press ml-auto flex h-11 w-11 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 active:scale-[0.98]">
          <Icon name="close" className="h-5 w-5" />
        </button>
      </div>

      <div className="relative my-3 w-full max-w-md flex-1">
        {!states ? (
          <div className="flex h-full items-center justify-center text-lg text-white/80">Loading…</div>
        ) : !top && !flying.length ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-center text-white">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500 shadow-[0_0_40px_rgba(16,185,129,0.6)]">
              <CheckIcon className="h-10 w-10" />
            </span>
            <p className="text-2xl font-bold">All done</p>
            <p className="text-lg text-white/80 tabular-nums">
              {approved} approved · {rejected} rejected
            </p>
            {skipped > 0 && <p className="text-lg text-white/80 tabular-nums">{skipped === 1 ? "1 skipped, still waiting" : `${skipped} skipped, still waiting`}</p>}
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
                const depth = k === 1 ? "(1 - var(--lift, 0))" : k; // --lift: how far the top card is dragged
                return (
                  <DeckCard
                    key={p.id}
                    part={p}
                    state={states[p.id]}
                    style={{ transform: `translateY(calc(${depth} * 22px)) scale(calc(1 - ${depth} * 0.06))`, transformOrigin: "50% 100%", opacity: `calc(1 - ${depth} * 0.2)`, transition: "transform var(--deck-t, 220ms) ease-out" }}
                    behind
                  />
                );
              })}
            {top && (
              <TopCard
                key={top.id}
                part={top}
                state={states[top.id]}
                onDecide={(d, from) => decide(top.id, d, from)}
                onPicture={top.isManual ? undefined : () => setStage({ part: top, view: "part" })}
                enterFrom={returning?.id === top.id ? returning.dir : undefined}
                edit={{ save: (key, changes) => edits.save(top.id, key, changes), reset: (key, fields) => edits.reset(top.id, key, fields), saving }}
              />
            )}
            {flying.map((f) => {
              const p = byId.get(f.id);
              return p && <DeckCard key={`fly-${f.id}`} part={p} state={states[f.id]} fly={f.dir} flyFrom={f.from} onGone={landed} />;
            })}
          </>
        )}
      </div>

      {stage && (
        <PartStage
          partId={ownerPartId(stage.part)}
          robotId={robotId ?? null}
          modelKey={stage.part.modelKey}
          name={partTitle(stage.part)}
          view={stage.view}
          onView={(view) => setStage((s) => s && { ...s, view })}
          onClose={() => setStage(null)}
        />
      )}

      {top && states && (
        <div className="flex w-full max-w-md items-center justify-center gap-2 sm:gap-5">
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
          <button
            type="button"
            onClick={() => decide(top.id, "skip")}
            aria-label="Skip"
            title="Skip (S): leave it waiting and go to the next part"
            className="press flex h-13 w-13 items-center justify-center rounded-full border-2 border-sky-400 bg-surface text-sky-500 shadow-lg hover:bg-sky-500 hover:text-white active:scale-[0.95]"
          >
            <Icon name="arrow" className="h-6 w-6" />
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}

// The card on top: follows the finger or mouse, tilting, with APPROVE / REJECT showing as it goes.
// Let go past the line (or flicked) and it decides; short of it, it springs back. A tap, with no
// drag, opens the part's window. The card is moved straight from the pointer events (its own
// transform, and --lean / --lift for the stamps and the card behind): drawing the deck again on
// every move lagged behind the finger on phones (Harel, 2026-12-23).
type Drop = { x: number; y: number };
// A dragged card's place and tilt.
const cardAt = (p: Drop) => `translate(${p.x}px, ${p.y * 0.25}px) rotate(${p.x / 18}deg)`;
const UP = "translateY(-110vh)"; // where a skipped card goes
type Edit = { save: (key: string, changes: PartChanges) => void; reset: (key: string, fields: string[]) => void; saving: string | null };

function TopCard({ part, state, onDecide, onPicture, enterFrom, edit }: { part: CardPart; state?: State; onDecide: (d: Decision, from?: Drop) => void; onPicture?: () => void; enterFrom?: Dir; edit: Edit }) {
  const card = useRef<HTMLDivElement>(null);
  // Brought back by Back: slides in from the side it left by.
  useLayoutEffect(() => {
    if (enterFrom !== undefined) card.current?.animate([{ transform: enterFrom ? cardAt({ x: enterFrom * 700, y: 0 }) : UP }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
  }, [enterFrom]);
  const start = useRef<{ x: number; y: number; id: number; on: "picture" | "control" | "card"; last: { x: number; t: number }[] } | null>(null);
  const moved = useRef(false);
  const place = (at: Drop | null) => {
    const el = card.current;
    const deck = el?.parentElement;
    if (!el || !deck) return;
    const lean = at ? Math.max(-1, Math.min(1, at.x / THRESHOLD)) : 0;
    deck.style.setProperty("--deck-t", at ? "0ms" : "220ms");
    deck.style.setProperty("--lift", String(Math.abs(lean)));
    el.style.setProperty("--lean", String(lean));
    el.style.transform = at ? cardAt(at) : "";
  };
  const down = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement;
    // A second finger, and presses in a picker's panel (React bubbles them here), aren't the card's.
    if (e.button !== 0 || !e.isPrimary || !card.current?.contains(t)) return;
    // A swipe may start on a value or its ✕ too: they fill most of the card on a phone.
    const on = t.closest("button, a") ? "control" : t.closest("[data-deck-picture]") ? "picture" : "card";
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, on, last: [{ x: e.clientX, t: e.timeStamp }] };
    moved.current = false;
  };
  const move = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x;
    const y = e.clientY - s.y;
    if (!moved.current) {
      if (Math.hypot(x, y) < SLOP) return;
      moved.current = true;
      card.current?.setPointerCapture(e.pointerId); // only now: a tap on a value stays its own
    }
    s.last = [...s.last.filter((p) => e.timeStamp - p.t < 100), { x: e.clientX, t: e.timeStamp }];
    place({ x, y });
  };
  const up = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    start.current = null;
    if (!moved.current) {
      if (s.on === "picture" && onPicture) onPicture();
      else if (s.on !== "control") void openPartWindow(part.id);
      return;
    }
    const first = s.last[0];
    const speed = first && e.timeStamp > first.t ? (e.clientX - first.x) / (e.timeStamp - first.t) : 0;
    const x = e.clientX - s.x;
    place(null);
    if (Math.abs(x) > THRESHOLD || (Math.abs(speed) > FLICK && Math.abs(x) > 30 && Math.sign(speed) === Math.sign(x))) onDecide(x > 0 ? "approve" : "reject", { x, y: e.clientY - s.y });
  };
  // The browser took the touch over (scrolling the values up or down): never a tap or a decision.
  const cancel = (e: React.PointerEvent) => {
    if (start.current?.id !== e.pointerId) return;
    start.current = null;
    place(null);
  };
  return (
    <DeckCard
      cardRef={card}
      part={part}
      state={state}
      style={{ transition: "transform var(--deck-t, 220ms) cubic-bezier(0.2, 0.8, 0.2, 1)", willChange: "transform" }}
      handlers={{
        onPointerDown: down,
        onPointerMove: move,
        onPointerUp: up,
        onPointerCancel: cancel,
        // A swipe that started on a button doesn't press it.
        onClickCapture: (e) => {
          if (!moved.current) return;
          moved.current = false;
          if (card.current?.contains(e.target as Node)) e.stopPropagation();
        },
      }}
      edit={edit}
    />
  );
}

function DeckCard({
  part,
  state,
  style,
  behind = false,
  fly,
  flyFrom,
  onGone,
  cardRef,
  handlers,
  edit,
}: {
  part: CardPart;
  state?: State;
  style?: React.CSSProperties;
  behind?: boolean;
  fly?: Dir;
  flyFrom?: Drop;
  onGone?: (id: string) => void;
  cardRef?: React.RefObject<HTMLDivElement | null>;
  handlers?: React.HTMLAttributes<HTMLDivElement>;
  edit?: Edit;
}) {
  // Leaving: off the side it was sent, turning, from where it was let go (a skipped one straight up).
  const leaving = fly !== undefined;
  const own = useRef<HTMLDivElement>(null);
  const ref = cardRef ?? own;
  const id = part.id;
  const fromX = flyFrom?.x ?? 0;
  const fromY = flyFrom?.y ?? 0;
  useLayoutEffect(() => {
    if (fly === undefined) return;
    const out = fly === 0 ? UP : `translate(calc(${fly} * (50vw + 20rem)), 40px) rotate(${fly * 24}deg)`;
    const run = ref.current?.animate([{ transform: cardAt({ x: fromX, y: fromY }) }, { transform: out }], { duration: FLY_MS, easing: "cubic-bezier(0.3, 0.3, 0.7, 0.9)", fill: "forwards" });
    if (!run) return;
    run.onfinish = () => onGone?.(id);
    return () => run.cancel();
  }, [fly, fromX, fromY, id, onGone, ref]);
  // A new name shows in the title itself, not as a row below (Harel, 2026-12-24).
  const rows = state ? changeRows(state).filter((r) => r.key !== "displayName") : [];
  const renamed = nameChange(part, state);
  const kept = state ? keptRows(part, state) : [];
  return (
    <div
      {...handlers}
      ref={ref}
      style={{ ...style, ...(leaving ? { "--lean": fly, pointerEvents: "none" } : undefined) } as React.CSSProperties}
      className={`absolute inset-x-0 top-0 bottom-12 flex touch-none select-none flex-col overflow-hidden rounded-3xl border border-line-strong bg-surface shadow-[0_24px_60px_-20px_rgba(0,0,0,0.6)] ${behind ? "pointer-events-none" : "cursor-grab [-webkit-touch-callout:none] active:cursor-grabbing"}`}
    >
      <div data-deck-picture className={`thumb-well thumb-made relative flex h-[34%] min-h-28 shrink-0 items-center justify-center ${!behind && !leaving && !part.isManual ? "cursor-zoom-in" : ""}`}>
        {part.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable
          <img src={part.thumbUrl} alt="" draggable={false} className="thumb-edge h-full w-full object-contain p-4" />
        ) : (
          <span className="text-sm text-muted">{part.isManual ? "Manual part" : "No picture yet"}</span>
        )}
        {!behind && !leaving && <DeckDrawing part={part} />}
        {!behind && (
          <>
            <span
              style={{ opacity: "clamp(0, var(--lean, 0), 1)" }}
              className="pointer-events-none absolute top-4 left-4 z-20 -rotate-12 rounded-xl border-4 border-emerald-500 px-3 py-1 text-3xl font-black tracking-wide text-emerald-500"
            >
              {leaving ? "APPROVED" : "APPROVE"}
            </span>
            <span
              style={{ opacity: "clamp(0, -1 * var(--lean, 0), 1)" }}
              className="pointer-events-none absolute top-4 right-4 z-20 rotate-12 rounded-xl border-4 border-rose-500 px-3 py-1 text-3xl font-black tracking-wide text-rose-500"
            >
              {leaving ? "REJECTED" : "REJECT"}
            </span>
          </>
        )}
        <span className="absolute right-3 bottom-3 rounded-full bg-black/60 px-2.5 py-0.5 text-base font-bold text-white tabular-nums">×{part.quantity}</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 sm:p-5">
        <div className="min-w-0">
          {renamed ? (
            <div className={`flex items-center gap-2 ${edit?.saving === "displayName" ? "animate-pulse" : ""}`}>
              <h2 translate="no" className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-1.5 leading-tight">
                <s className="max-w-full truncate text-base font-medium text-muted decoration-rose-400/80">{renamed.from}</s>
                <span className="text-lg font-medium text-muted">→</span>
                <span className={`${NEW_VALUE} max-w-full wrap-anywhere sm:text-2xl`}>{renamed.to}</span>
              </h2>
              {edit && renamed.canPutBack && <PutBack label="name" from={renamed.from} busy={!!edit.saving} onClick={() => edit.reset("displayName", ["displayName"])} />}
            </div>
          ) : (
            <h2 translate="no" className="truncate text-2xl leading-tight font-bold sm:text-3xl">{partTitle(part)}</h2>
          )}
          {part.systemName && <p className="truncate text-sm text-muted">{part.systemName}</p>}
        </div>
        {!state ? (
          <p className="text-lg text-muted">Nothing waits for this part any more.</p>
        ) : (
          <dl className="-mx-1 min-h-0 touch-pan-y space-y-2.5 overflow-y-auto px-1 pt-0.5">
            {rows.map((r) => (
              <div key={r.key} className={edit?.saving === r.key ? "animate-pulse" : ""}>
                <dt className="text-xs font-semibold tracking-wide text-subtle uppercase">{r.label}</dt>
                <dd className="flex items-center gap-x-2">
                  <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
                    <span className="text-base text-muted line-through decoration-rose-400/80">{r.from}</span>
                    <span className="text-lg text-muted">→</span>
                    {edit ? <RowEditor row={r} part={part} save={(changes) => edit.save(r.key, changes)} /> : <span className={NEW_VALUE}>{r.to}</span>}
                  </span>
                  {edit && <PutBack label={r.label.toLowerCase()} from={r.from} busy={!!edit.saving} onClick={() => edit.reset(r.key, r.fields)} />}
                </dd>
              </div>
            ))}
            {kept.length > 0 && (
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {kept.map((k) => (
                  <div key={k.label} className="min-w-0">
                    <dt className="text-xs font-semibold tracking-wide text-subtle uppercase">{k.label}</dt>
                    <dd className={`text-lg ${k.value ? "text-fg" : "text-amber-500"}`} translate={k.team ? "no" : undefined}>
                      {k.value ?? "Not set"}
                    </dd>
                  </div>
                ))}
              </div>
            )}
            {state.reason && <p className="text-sm text-muted">{state.reason}</p>}
          </dl>
        )}
      </div>
    </div>
  );
}

const NEW_VALUE = "rounded-lg bg-sky-500/10 px-2 py-0.5 text-xl font-bold text-fg ring-2 ring-sky-400/70 shadow-[0_0_14px_rgba(56,189,248,0.35)]";

// A changed field's ✕: just that field back as it was.
function PutBack({ label, from, busy, onClick }: { label: string; from: string; busy: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-label={`Put back ${label}`}
      title={`Put back the old ${label} (${from}); the rest of the suggestion stays`}
      className="press flex h-9 w-9 shrink-0 items-center justify-center self-center rounded-full border border-line text-subtle hover:border-rose-400 hover:bg-rose-500 hover:text-white active:scale-[0.95] disabled:opacity-40"
    >
      <Icon name="close" className="h-4 w-4" />
    </button>
  );
}

// The part's old and new name when the suggestion changes it. One made already (it can be put
// back), or a letter bump that is made only on Approve. No name of its own: Onshape's is shown.
function nameChange(part: CardPart, state?: State): { from: string; to: string; canPutBack: boolean } | null {
  const shown = (v: unknown) => (typeof v === "string" && v ? v : (part.onshapeName ?? "Unnamed part"));
  const c = state?.changes.displayName;
  if (c) return { from: shown(c.from), to: shown(c.to), canPutBack: true };
  return part.pendingName && part.pendingName !== partTitle(part) ? { from: partTitle(part), to: part.pendingName, canPutBack: false } : null;
}

// One row per thing the suggestion changes, as "old → new" (the part window's rows, big). `fields`:
// what the row's ✕ puts back. A material and its inventory item are one row (one picker sets both).
type Row = { key: string; fields: string[]; label: string; from: string; to: string };
function changeRows(state: State): Row[] {
  const has = (f: string) => f in state.changes;
  const rows = Object.entries(state.changes)
    .filter(([field]) => field !== "inventoryItemId" || (!state.pendingItem && !has("material")))
    .map(([field, c]) => ({
      key: field,
      fields: field === "material" && has("inventoryItemId") && !state.pendingItem ? ["material", "inventoryItemId"] : [field],
      label: reviewFieldLabel(field),
      from: formatReviewValue(field, c.from, state.itemNames),
      to: formatReviewValue(field, c.to, state.itemNames),
    }));
  if (state.pendingItem)
    rows.push({
      key: "pending:inventoryItemId",
      fields: ["pending:inventoryItemId"],
      label: "Inventory item",
      from: formatReviewValue("inventoryItemId", state.changes.inventoryItemId?.from ?? null, state.itemNames),
      to: state.pendingItem,
    });
  return rows;
}

// What a made part is made of and on when the suggestion doesn't change it: a card with only a new
// name looked as if nobody knew the part is a 3D print (Harel, 2026-12-22).
function keptRows(part: CardPart, state: State): { label: string; value: string | null; team?: boolean }[] {
  if (part.classification === "cots") return [];
  const rows: { label: string; value: string | null; team?: boolean }[] = [];
  if (!("material" in state.changes)) rows.push({ label: "Material", value: part.material || null, team: !!part.material });
  if (!("process1" in state.changes)) rows.push({ label: "Process", value: part.process1 ? machineName(part.process1) : null });
  return rows;
}

const PROCESS1_OPTIONS = (): Option[] => [...machineOptions("Process"), { value: COTS_PROCESS, label: "COTS" }];

// The new value as a picker: the same lists as the part's fields (fields.tsx), shown big. Fields
// with no picker here (links, price…) stay as text; the part window edits those.
function RowEditor({ row, part, save }: { row: Row; part: CardPart; save: (changes: PartChanges) => void }) {
  const materials = useMaterials();
  const canWork = useCan("work");
  const canClassify = useCan("classify");
  const pick = (options: Option[], value: string | null, onPick: (v: string | null) => void, locked: boolean, shown = row.to, freeText?: (typed: string) => string) => (
    <span className="max-w-full min-w-0">
      <Popover locked={locked} triggerClassName={`${NEW_VALUE} max-w-full hover:text-fg pointer-coarse:min-h-9`} trigger={<span className="truncate">{shown}</span>}>
        {(close) => (
          <OptionList
            options={options}
            value={value}
            placeholder="Search…"
            freeText={freeText}
            onPick={(v) => {
              onPick(v);
              close();
            }}
          />
        )}
      </Popover>
    </span>
  );
  switch (row.key) {
    case "classification":
      return pick(TYPE_OPTIONS, part.classification, (v) => v && save({ classification: v as "inhouse" | "cots" | "undefined" }), !canClassify);
    case "material":
    case "inventoryItemId":
      return pick(materialOptions(materials), materialValue(part), (v) => save(pickMaterial(materials, v)), !canWork, row.to, freeMaterial);
    case "process1":
      return pick(PROCESS1_OPTIONS(), part.process1, (v) => save({ process1: v }), !canWork);
    case "addedProcesses": {
      // Each added process its own picker; "— Remove this process —" takes it away.
      const list = (part.addedProcesses ?? []).map((p, from) => ({ machine: p.machine, qa: p.qa, from }));
      if (!list.length) return <span className={NEW_VALUE}>{row.to}</span>;
      const options = machineOptions("Process").map((o) => (o.value === null ? { ...o, label: "— Remove this process —" } : o));
      return (
        <span className="flex flex-wrap items-center gap-1.5">
          {list.map((p, i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              {i > 0 && <span className="text-muted">→</span>}
              {pick(options, p.machine, (v) => save({ addedProcesses: v ? list.map((q, j) => (j === i ? { ...q, machine: v } : q)) : list.filter((_, j) => j !== i) }), !canWork, machineName(p.machine))}
            </span>
          ))}
        </span>
      );
    }
    default:
      return <span className={NEW_VALUE}>{row.to}</span>;
  }
}

// The card's drawing button, top left of its picture (Harel, 2026-12-22): glows blue when the app
// made the part's drawing, and opens it. A part with only a drawing file opens that; one with none
// lets CAD make it. Presses stay off the card, so they never drag it or open the part's window.
function DeckDrawing({ part }: { part: CardPart }) {
  const canDraw = useCan("draw");
  const [open, setOpen] = useState(false);
  const file = part.files.find((f) => f.type === "drawing") ?? null;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const made = !!part.hasDrawing;
  const cots = part.classification === "cots";
  if (!made && !file && (!canDraw || cots || part.isManual)) return null;
  const { label, title } = drawingButtonLabel(part);
  return (
    <div className="absolute top-3 left-3 z-10" onPointerDown={stop} onPointerUp={stop} onClick={stop}>
      {made || file ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={label}
          title={made ? `${title} (made in OrbitParts)` : title}
          className={`overlay-btn relative ${made ? "ring-2 ring-sky-400 shadow-[0_0_14px_3px_rgba(56,189,248,0.65)]" : ""}`}
        >
          <Icon name="drawing" />
          {part.drawingChanged ? <ChangedDot /> : part.drawingOutdated && <OutdatedDot />}
        </button>
      ) : (
        <DrawingAction partId={ownerPartId(part)} hasDrawing={false} compact icon="drawing" />
      )}
      {open && <DrawingPreview partId={ownerPartId(part)} systemId={part.systemId} title={partTitle(part)} hasDrawing={made} file={file} onClose={() => setOpen(false)} />}
    </div>
  );
}
