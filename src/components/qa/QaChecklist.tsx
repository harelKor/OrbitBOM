"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { addPartQaLine, deletePartQaLine, putBackQaLine, submitPartQa } from "@/app/(app)/qa-actions";
import { Dialog } from "@/components/Dialog";
import { midStatus, statusText } from "@/config/statuses";
import { ownerPartId, partPicture, partTitle, type CardPart } from "@/components/bom/types";
import { DrawingPreview } from "@/components/drawing/DrawingPreview";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { answerFor, approveBlocker, holds, sizeOf, type QaAnswer, type QaFailOutcome, type QaLine, type QaOutcome } from "@/lib/qa/checklist";
import { forgetAnswers, keepAnswers, keptAnswers } from "@/lib/qa/keptAnswers";
import type { PartQa } from "@/lib/qa/qa";
import { safeAction } from "@/lib/safeAction";
import { usePermissions } from "@/components/shell/ModeContext";
import { FailWindow, type FailWay } from "./FailWindow";
import { QaSheet } from "./QaSheet";

// The QA window (plan/qa-beside-drawing.md, Harel 2026-12-27): the part's drawing with its checklist
// (lib/qa/checklist.ts) under it on a phone, beside it on a computer. Every line has its own Pass and
// Fail, in any order, and nothing is typed. Pressing a line lights up its place on the drawing, and
// pressing what is coloured there its line. Fail and Approve are at the bottom; once a line failed,
// the two ways to send the part back (Secondary-P, Reproduction; a bought part is ordered again).
// Opened by the big check on a Ready for QA card.
// A prototype's part has no list: one button, "Good enough to test", or Fail (Harel, 2026-12-31).

export async function fetchPartQa(partId: string): Promise<PartQa> {
  const res = await fetch(`/api/parts/${partId}/qa`, { cache: "no-store" });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? "Couldn't load the checklist.");
  return body;
}

export function QaChecklist({ part, checkTo, failAs = null, onClose, onDone }: { part: CardPart; checkTo: string; failAs?: FailWay | null /* opens on sending it back this way */; onClose: () => void; onDone: (outcome: QaOutcome, batchId?: string) => void /* an approval's history batch, for its Undo */ }) {
  const [qa, setQa] = useState<PartQa | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, QaAnswer>>({});
  const [goneOn, setGoneOn] = useState<string | null>(null); // when the answers it goes on from were kept
  const [picked, setPicked] = useState<string | null>(null);
  const [failing, setFailing] = useState<FailWay | null>(failAs);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null); // about the drawing
  const [viewing, setViewing] = useState(false);
  const [pending, start] = useTransition();
  const list = useRef<HTMLDivElement>(null);
  const reload = () =>
    fetchPartQa(part.id)
      .then((q) => {
        if (qa && q.round !== qa.round) {
          // Checked, or made again, while the window was open.
          setAnswers({});
          setGoneOn(null);
        }
        setQa(q);
      })
      .catch((e: Error) => setLoadError(e.message));
  useEffect(() => {
    let live = true;
    fetchPartQa(part.id)
      .then((q) => {
        if (!live) return;
        const kept = q.waiting ? keptAnswers(part.id, q.round, q.lines) : null;
        if (kept) {
          setAnswers(kept.answers);
          setGoneOn(kept.at);
        }
        setQa(q);
      })
      .catch((e: Error) => live && setLoadError(e.message));
    return () => {
      live = false;
    };
  }, [part.id]);
  // A line picked on the drawing may be further down the list.
  useEffect(() => {
    if (picked) list.current?.querySelector(`[data-line="${CSS.escape(picked)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [picked]);

  const put = (next: Record<string, QaAnswer>) => {
    setAnswers(next);
    if (qa) keepAnswers(part.id, qa.round, next);
  };
  // Pressed again, an answer is taken back. Each is kept with the line as it reads (`seen`), so a line
  // whose size or tolerance changed since is open again.
  const answer = (l: QaLine, pass: boolean) => put(holds(l, answers[l.key])?.pass === pass ? Object.fromEntries(Object.entries(answers).filter(([k]) => k !== l.key)) : { ...answers, [l.key]: answerFor(l, pass) });
  const lines = useMemo(() => qa?.lines ?? [], [qa]);
  const states = Object.fromEntries(lines.map((l) => [l.key, holds(l, answers[l.key])?.pass]));
  // Doing the QA is CAD's (review) while the part waits for it; otherwise the window shows the
  // list it will be checked against and its earlier QAs (the part window's QA row).
  const { canReview } = usePermissions();
  const doing = !!qa?.waiting && canReview;
  const failed = lines.filter((l) => states[l.key] === false);
  const left = lines.filter((l) => states[l.key] === undefined).length;
  const pieces = qa?.pieces ?? { count: 1, failed: 1, again: "make" as const };
  const send = (outcome: QaOutcome, note: string | null = null, bad?: number, photo: string | null = null, given = answers) =>
    start(async () => {
      setError(null);
      const r = await safeAction(() => submitPartQa(part.id, given, outcome, note, bad, photo));
      if (!r.error) {
        forgetAnswers(part.id);
        return onDone(outcome, r.batchId);
      }
      setError(r.error);
      reload(); // its lines may have changed while the window was open
    });
  const sourceId = part.spareOf ?? ownerPartId(part);
  const beside = !qa || qa.drawing.app || !!qa.drawing.file || !!partPicture(part);
  const both = !!qa?.drawing.app && !!qa.drawing.file;
  const red = "btn min-h-12 w-full justify-center border-rose-500/60 text-base font-semibold text-bad active:scale-[0.98]";

  return (
    <Dialog
      open
      onClose={onClose}
      title={`QA · ${partTitle(part)}`}
      sheet
      fill
      width={beside ? "w-[min(84rem,calc(100vw-2rem))]" : "w-[min(30rem,calc(100vw-2rem))]"}
      compact
      actions={
        both && (
          <button type="button" className="btn h-9 text-xs active:scale-[0.98]" onClick={() => setViewing(true)}>
            View drawing
          </button>
        )
      }
    >
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        {!qa && !loadError && <div className="skeleton aspect-[297/210] max-h-[42dvh] w-full shrink-0 sm:aspect-auto sm:max-h-none sm:flex-1" />}
        {qa && <QaSheet part={part} sourceId={sourceId} title={partTitle(part)} drawing={qa.drawing} lines={lines} states={states} picked={picked} onPick={setPicked} onNotice={setNotice} />}
        <div className={`flex min-h-0 flex-1 flex-col ${beside ? "sm:w-96 sm:flex-none" : ""}`}>
          <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {loadError && <Notice tone="error" className="m-3">{loadError}</Notice>}
            {!qa && !loadError && <p className="p-4 text-sm text-muted">Loading the checklist…</p>}
            {qa && (
              <>
                <p className="px-4 pt-2.5 pb-2 text-sm text-muted">
                  {doing
                    ? `${qa.stage === "final" ? "Final QA" : qa.stage === "bought" ? "Arrival QA" : `QA ${qa.stage}`}, ×${pieces.count}. ${qa.quick ? "A prototype's part only has to be good enough to test." : "Every line must pass to approve it."}`
                    : qa.quick
                      ? "A prototype's part has no checklist: its QA is one button."
                      : qa.waiting
                      ? "Waiting for CAD's QA. The lines it is checked against:"
                      : "Not waiting for QA now. Its next QA checks these lines (its drawing's sizes at the final QA):"}
                </p>
                {doing && goneOn && (
                  <div className="flex items-center gap-2 px-4 pb-2 text-sm text-muted">
                    <span className="min-w-0 flex-1">
                      <span>Continued from</span> <LocalTime at={goneOn} />
                    </span>
                    <button
                      type="button"
                      className="btn min-h-9 shrink-0 px-3 text-xs active:scale-[0.98]"
                      onClick={() => {
                        put({});
                        setGoneOn(null);
                      }}
                    >
                      Start over
                    </button>
                  </div>
                )}
                {notice && <Notice tone="warning" className="mx-3 mb-2">{notice}</Notice>}
                {qa.quick ? null : lines.length === 0 ? (
                  <p className="mx-3 rounded-lg border border-dashed border-line-strong p-4 text-center text-sm text-muted">No checklist lines for this part yet. Settings → QA checklists, its drawing&apos;s sizes or a line of its own add them.</p>
                ) : (
                  <ol className="border-t border-line">
                    {lines.map((l) => (
                      <LineRow key={l.key} line={l} state={states[l.key]} doing={doing} on={picked === l.key} onPick={() => setPicked(picked === l.key ? null : l.key)} onAnswer={(pass) => answer(l, pass)} />
                    ))}
                  </ol>
                )}
                <div className="space-y-2 p-3">
                  {qa.off.length > 0 && <TakenOff partId={part.id} off={qa.off} canPutBack={canReview} onPutBack={reload} />}
                  {canReview && !qa.quick && <AddLine partId={part.id} onAdded={reload} own={qa.own} />}
                  <LastQas last={qa.last} />
                </div>
              </>
            )}
          </div>
          {doing && (
            <div className="shrink-0 space-y-2 border-t border-line bg-surface p-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              {error && !failing && <Notice tone="error">{error}</Notice>}
              {failed.length ? (
                pieces.again === "order" ? (
                  <button type="button" className={red} disabled={pending} onClick={() => setFailing("In Order List")}>
                    Order again
                  </button>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" className={red} disabled={pending} onClick={() => setFailing("Secondary Production")}>
                      {midStatus("Secondary Production")}
                    </button>
                    <button type="button" className={red} disabled={pending} onClick={() => setFailing("Reproduction")}>
                      Reproduction
                    </button>
                  </div>
                )
              ) : (
                <div className="grid grid-cols-[1fr_2fr] gap-2">
                  <button type="button" className={red} disabled={pending} onClick={() => setFailing("ask")}>
                    Fail
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary min-h-12 w-full flex-col justify-center gap-0 text-base leading-tight font-semibold active:scale-[0.98]"
                    disabled={pending || (!qa.quick && !!approveBlocker(lines, answers))}
                    onClick={() => send("approved", null, undefined, null, qa.quick ? Object.fromEntries(lines.map((l) => [l.key, answerFor(l, true)])) : answers)}
                  >
                    <span>{qa.quick ? "Good enough to test" : "Approve"}</span>
                    <span className="text-xs font-normal">{left && !qa.quick ? `${left} left to check` : statusText(checkTo)}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {failing && qa && (
        <FailWindow
          way={failing}
          failed={failed}
          pieces={pieces}
          pending={pending}
          error={error}
          onClose={() => {
            setFailing(null);
            setError(null);
          }}
          onSend={(outcome: QaFailOutcome, note, bad, photo) => send(outcome, note, bad, photo)}
        />
      )}
      {viewing && qa && <DrawingPreview partId={sourceId} systemId={part.systemId} title={partTitle(part)} hasDrawing={qa.drawing.app} file={qa.drawing.file} onClose={() => setViewing(false)} />}
    </Dialog>
  );
}

// "Claude" of "Claude Opus 5.6".
const shortName = (name: string) => name.split(" ")[0];

// One line: what to check with its size, then Fail and Pass. Pressing its words shows where it is.
function LineRow({ line: l, state, doing, on, onPick, onAnswer }: { line: QaLine; state: boolean | undefined; doing: boolean; on: boolean; onPick: () => void; onAnswer: (pass: boolean) => void }) {
  const answer = "press min-h-11 min-w-14 shrink-0 rounded-lg px-2.5 text-sm font-semibold active:scale-[0.98]";
  return (
    <li data-line={l.key} className={`flex items-center gap-2 border-b border-line pr-3 transition-colors ${on ? "bg-accent/10 shadow-[inset_3px_0_0_var(--color-accent)]" : ""}`}>
      <button type="button" aria-pressed={on} onClick={onPick} className="min-h-14 min-w-0 flex-1 py-2 pl-4 text-left leading-tight">
        <span dir="auto" className="block font-medium text-fg">
          <span translate={l.from === "drawing" ? undefined : "no"}>{l.text}</span>
          {l.ai && (
            <span translate="no" title={l.ai.name} className="ms-1.5 text-xs font-semibold text-violet-600 dark:text-violet-300">
              {shortName(l.ai.name)}
            </span>
          )}
        </span>
        {sizeOf(l) && <span translate="no" className="mt-0.5 block text-sm text-muted tabular-nums">{sizeOf(l)}</span>}
        {l.ai?.old && <span className="mt-0.5 block text-xs text-warn">Written for an older shape of the part</span>}
        {on && l.ai?.why && <span dir="auto" translate="no" className="mt-0.5 block text-sm text-muted">{l.ai.why}</span>}
      </button>
      {doing && (
        <>
          <button type="button" aria-pressed={state === false} aria-label={`Fail: ${l.text}`} onClick={() => onAnswer(false)} className={`${answer} ${state === false ? "bg-rose-600 text-white" : "bg-raised text-fg-2"}`}>
            Fail
          </button>
          <button type="button" aria-pressed={state === true} aria-label={`Pass: ${l.text}`} onClick={() => onAnswer(true)} className={`${answer} ${state === true ? "bg-emerald-600 text-white" : "bg-raised text-fg-2"}`}>
            Pass
          </button>
        </>
      )}
    </li>
  );
}

const FOLD = "press flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-semibold text-fg-2 [&::-webkit-details-marker]:hidden";

// What Claude took off this part's list, never unseen: Put back keeps a line on for good.
function TakenOff({ partId, off, canPutBack, onPutBack }: { partId: string; off: PartQa["off"]; canPutBack: boolean; onPutBack: () => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <details className="group rounded-lg border border-line">
      <summary className={FOLD}>
        <span aria-hidden className="text-xs text-subtle transition-transform group-open:rotate-90">▶</span>
        {off.length === 1 ? `1 line ${shortName(off[0].name)} took off` : `${off.length} lines ${shortName(off[0].name)} took off`}
      </summary>
      <ul className="space-y-2 px-3 pb-3">
        {off.map((o) => (
          <li key={o.key} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 leading-snug">
              <span dir="auto" translate="no" className="block text-fg">{o.text}</span>
              <span dir="auto" translate="no" className="block text-xs text-muted">{o.why}</span>
            </span>
            {canPutBack && (
              <button
                type="button"
                className="btn min-h-10 shrink-0 px-3 text-xs active:scale-[0.98]"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await safeAction(() => putBackQaLine(partId, o.key));
                    setError(r.error ?? null);
                    if (!r.error) onPutBack();
                  })
                }
              >
                Put back
              </button>
            )}
          </li>
        ))}
        {error && <li className="text-xs text-bad">{error}</li>}
      </ul>
    </details>
  );
}

// A line for this one part, kept for its next QAs too (and its spare copies').
export function AddLine({ partId, own, onAdded }: { partId: string; own: PartQa["own"]; onAdded: () => void }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ error?: string }>, then?: () => void) =>
    start(async () => {
      const r = await safeAction(fn);
      setError(r.error ?? null);
      if (!r.error) {
        then?.();
        onAdded();
      }
    });
  return (
    <details className="group rounded-lg border border-line">
      <summary className={FOLD}>
        <span aria-hidden className="text-xs text-subtle transition-transform group-open:rotate-90">▶</span>
        This part&apos;s own lines <span className="font-mono text-xs font-normal text-subtle tabular-nums">{own.length}</span>
      </summary>
      <div className="space-y-2 px-3 pb-3">
        {own.map((o) => (
          <div key={o.id} className="flex items-center gap-2 text-sm">
            <span dir="auto" translate="no" className="min-w-0 flex-1">
              {o.text}
              {o.ai && <span className="ms-1.5 text-xs font-semibold text-violet-600 dark:text-violet-300">{shortName(o.ai.name)}</span>}
            </span>
            <button type="button" className="press h-8 w-8 rounded-md text-bad hover:bg-raised active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9" aria-label={`Remove "${o.text}"`} disabled={pending} onClick={() => run(() => deletePartQaLine(o.id))}>
              ✕
            </button>
          </div>
        ))}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => addPartQaLine(partId, text),
              () => setText(""),
            );
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder="e.g. Slot fits the ½″ hex" className="input h-9 min-w-0 flex-1 basis-48 text-sm" />
          <button className="btn h-9 px-3 text-xs active:scale-[0.98]" disabled={pending || !text.trim()}>
            + Add
          </button>
        </form>
        {error && <p className="text-xs text-bad">{error}</p>}
      </div>
    </details>
  );
}

const OUTCOME_TEXT: Record<QaOutcome, string> = { approved: "Approved", Reproduction: "Reproduction", "Secondary Production": "Secondary Production", "In Order List": "Ordered again" };

export function LastQas({ last }: { last: PartQa["last"] }) {
  if (!last.length) return null;
  return (
    <div className="space-y-1.5 border-t border-line pt-3">
      <div className="label">Earlier QAs</div>
      {last.map((q, i) => (
        <div key={i} className="text-xs text-muted">
          <span className={`font-semibold ${q.outcome === "approved" ? "text-ok" : "text-bad"}`}>{OUTCOME_TEXT[q.outcome]}</span>
          {q.by && ` by ${q.by}`}, <LocalTime at={q.at} />
          {q.pieces && <span className="block">{`${q.pieces.failed} of ${q.pieces.of} failed`}</span>}
          {q.failed.length > 0 && <span className="block">Failed: {q.failed.join(", ")}</span>}
          {q.note && <span dir="auto" className="block">“{q.note}”</span>}
        </div>
      ))}
    </div>
  );
}
