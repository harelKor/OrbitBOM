"use client";

import { statusText } from "@/config/statuses";
import { useEffect, useState, useTransition } from "react";
import { addPartQaLine, deletePartQaLine, submitPartQa } from "@/app/(app)/qa-actions";
import { Dialog } from "@/components/Dialog";
import { ownerPartId, partTitle, type CardPart } from "@/components/bom/types";
import { DrawingPreview } from "@/components/drawing/DrawingPreview";
import { Icon } from "@/components/ui/Icon";
import { StepButton } from "@/components/ui/Stepper";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { approveBlocker, type QaAnswer, type QaLine, type QaOutcome } from "@/lib/qa/checklist";
import type { PartKind } from "@/lib/parts/kind";
import type { PartQa } from "@/lib/qa/qa";
import { safeAction } from "@/lib/safeAction";
import { usePermissions } from "@/components/shell/ModeContext";

// The QA window (Harel, 2026-12-17): the part's checklist (lib/qa/checklist.ts), each line Pass or
// Fail, a measured line with the size found. Approve shows once every line passed; a failed line
// (or a note) asks how many pieces failed (Harel, 2026-12-24) and offers Reproduction (make them
// again) or, for all of them, Secondary Production (change it, then release again), the checker's
// choice; a bought part's are ordered again. Opened by the big check on a Ready for QA card.

export async function fetchPartQa(partId: string): Promise<PartQa> {
  const res = await fetch(`/api/parts/${partId}/qa`, { cache: "no-store" });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? "Couldn't load the checklist.");
  return body;
}

export function QaChecklist({ part, checkTo, onClose, onDone }: { part: CardPart; checkTo: string; onClose: () => void; onDone: (outcome: QaOutcome) => void }) {
  const [qa, setQa] = useState<PartQa | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, QaAnswer>>({});
  const [note, setNote] = useState("");
  const [typed, setTyped] = useState<string | null>(null); // how many failed; null = as it starts
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState(false);
  const [pending, start] = useTransition();
  const reload = () =>
    fetchPartQa(part.id)
      .then(setQa)
      .catch((e: Error) => setLoadError(e.message));
  useEffect(() => {
    let live = true;
    fetchPartQa(part.id)
      .then((q) => live && setQa(q))
      .catch((e: Error) => live && setLoadError(e.message));
    return () => {
      live = false;
    };
  }, [part.id]);

  // A size typed before Pass / Fail is picked doesn't count as either yet.
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const set = (key: string, patch: Partial<QaAnswer>) => {
    if (patch.pass !== undefined) setPicked((p) => new Set(p).add(key));
    setAnswers((a) => ({ ...a, [key]: { ...a[key], ...patch, pass: patch.pass ?? a[key]?.pass ?? false } }));
  };
  const lines = qa?.lines ?? [];
  // Doing the QA is CAD's (review) while the part waits for it; otherwise the window shows the
  // list it will be checked against and its earlier QAs (the part window's QA row).
  const { canReview } = usePermissions();
  const doing = !!qa?.waiting && canReview;
  const checkedCount = lines.filter((l) => picked.has(l.key)).length;
  const failed = lines.some((l) => picked.has(l.key) && !answers[l.key].pass);
  const pieces = qa?.pieces ?? { count: 1, failed: 1, again: "make" as const };
  const bad = typed === null ? pieces.failed : Number(typed);
  const badOk = Number.isInteger(bad) && bad >= 1 && bad <= pieces.count;
  const setBad = (n: number) => setTyped(String(Math.min(Math.max(n, 1), pieces.count)));
  const blocker = qa ? approveBlocker(lines, answers) : "…";
  const send = (outcome: QaOutcome) =>
    start(async () => {
      setError(null);
      const r = await safeAction(() => submitPartQa(part.id, answers, outcome, note.trim() || null, outcome === "approved" ? undefined : bad));
      if (r.error) setError(r.error);
      else onDone(outcome);
    });

  return (
    <Dialog open onClose={onClose} title={`QA · ${partTitle(part)}`} sheet>
      <div className="space-y-4">
        {loadError && <Notice tone="error">{loadError}</Notice>}
        {!qa && !loadError && <p className="text-sm text-muted">Loading the checklist…</p>}
        {qa && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 basis-56 text-sm text-muted">
              {doing
                ? `${qa.stage === "final" ? "Final QA" : qa.stage === "bought" ? "Arrival QA" : `QA ${qa.stage}`}, ×${pieces.count}. Every line must pass to approve it.`
                : qa.waiting
                  ? "Waiting for CAD's QA. The lines it is checked against:"
                  : "Not waiting for QA now. Its next QA checks these lines (its drawing's sizes at the final QA):"}
              </p>
              {(qa.drawing.app || qa.drawing.file) && (
                <button type="button" className="btn h-9 gap-1.5 text-xs active:scale-[0.98] pointer-coarse:h-11" onClick={() => setViewing(true)}>
                  <Icon name="drawing" className="h-4 w-4" /> View drawing
                </button>
              )}
            </div>
            {doing && lines.length > 0 && (
              <div className="flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
                  <div className={`h-full rounded-full transition-[width] duration-200 ${failed ? "bg-rose-500" : "bg-emerald-500"}`} style={{ width: `${(checkedCount / lines.length) * 100}%` }} />
                </div>
                <span className="font-mono text-xs text-muted tabular-nums">
                  {checkedCount}/{lines.length}
                </span>
              </div>
            )}
            {lines.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line-strong p-4 text-center text-sm text-muted">No checklist lines for this part yet. Settings → QA checklists, its drawing&apos;s sizes or a line of its own add them.</p>
            ) : (
              <div className="space-y-4">
                {sectionsOf(qa).map((sec) => (
                  <section key={sec.title}>
                    <h3 className="label mb-1">{sec.title}</h3>
                    <ol className="space-y-1.5">
                      {sec.lines.map((l) => (
                        <LineRow key={l.key} line={l} answer={answers[l.key]} state={picked.has(l.key) ? answers[l.key].pass : null} doing={doing} onSet={(patch) => set(l.key, patch)} />
                      ))}
                    </ol>
                  </section>
                ))}
              </div>
            )}
            {canReview && <AddLine partId={part.id} onAdded={reload} own={qa.own} />}
            {doing && (
              <>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder="Note (what's wrong, what to change)" className="input w-full resize-none text-sm" />
            {error && <Notice tone="error">{error}</Notice>}
            <div className="space-y-2">
              <button type="button" className="btn btn-primary h-11 w-full justify-center text-base active:scale-[0.98]" disabled={pending || !!blocker} onClick={() => send("approved")} title={blocker ?? undefined}>
                ✓ Approve: {statusText(checkTo)}
              </button>
              {blocker && lines.length > 0 && <p className="text-center text-xs text-subtle">{blocker}</p>}
              {(failed || note.trim()) && (
                <div className="space-y-2 rounded-lg border border-rose-500/40 p-2.5">
                  {pieces.count > 1 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-full text-sm font-medium text-fg sm:mr-auto sm:w-auto">How many failed?</span>
                      <StepButton step={-1} size="md" quiet label="One less failed" disabled={bad <= 1} onClick={() => setBad(bad - 1)} />
                      <input
                        value={typed ?? String(pieces.failed)}
                        onChange={(e) => setTyped(e.target.value.replace(/[^\d]/g, ""))}
                        onFocus={(e) => e.currentTarget.select()}
                        inputMode="numeric"
                        aria-label="How many failed"
                        className="input h-9 w-14 px-1 text-center font-mono text-base font-bold tabular-nums pointer-coarse:h-10"
                      />
                      <span className="font-mono text-sm text-muted tabular-nums">/ {pieces.count}</span>
                      <StepButton step={1} size="md" quiet label="One more failed" disabled={bad >= pieces.count} onClick={() => setBad(bad + 1)} />
                      <button type="button" className="btn h-9 px-3 text-xs active:scale-[0.98] pointer-coarse:h-10" disabled={bad === pieces.count} onClick={() => setBad(pieces.count)}>
                        All
                      </button>
                    </div>
                  )}
                  {!badOk && <p className="text-xs text-rose-600">{`Between 1 and ${pieces.count}.`}</p>}
                  {pieces.again === "order" ? (
                    <FailButton title={pieces.count > 1 && badOk ? `Order ${bad} again` : "Order again"} detail="Back on the Order List, with the reason" tone="rose" disabled={pending || !badOk} onClick={() => send("In Order List")} />
                  ) : badOk && bad < pieces.count ? (
                    <FailButton title={`Make ${bad} again`} detail={`The other ${pieces.count - bad} stay counted`} tone="rose" disabled={pending} onClick={() => send("Reproduction")} />
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <FailButton title="Reproduction" detail="Make it again from zero" tone="rose" disabled={pending || !badOk} onClick={() => send("Reproduction")} />
                      <FailButton title="Secondary Production" detail="Change it, then release" tone="orange" disabled={pending || !badOk} onClick={() => send("Secondary Production")} />
                    </div>
                  )}
                </div>
              )}
            </div>
              </>
            )}
            <LastQas last={qa.last} />
            {viewing && <DrawingPreview partId={part.spareOf ?? ownerPartId(part)} systemId={part.systemId} title={partTitle(part)} hasDrawing={qa.drawing.app} file={qa.drawing.file} onClose={() => setViewing(false)} />}
          </>
        )}
      </div>
    </Dialog>
  );
}

function FailButton({ title, detail, tone, disabled, onClick }: { title: string; detail: string; tone: "rose" | "orange"; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`btn h-auto min-h-11 w-full flex-col justify-center gap-0 py-1.5 text-center whitespace-normal active:scale-[0.98] ${tone === "rose" ? "border-rose-500/50 text-rose-600" : "border-orange-500/50 text-orange-600"}`} disabled={disabled} onClick={onClick}>
      <span className="text-sm leading-tight font-semibold">{title}</span>
      <span className="text-[0.6875rem] leading-tight text-muted">{detail}</span>
    </button>
  );
}

const SECTION: Record<PartKind, string> = { plate: "Plate", tube: "Tube", turned: "Shaft or turned part", print: "Print", bought: "Bought part" };

// The list in the order it's worked: the general lines, the part type's, its drawing's, its own.
function sectionsOf(qa: PartQa): { title: string; lines: QaLine[] }[] {
  const team = qa.lines.filter((l) => l.from === "list");
  return [
    { title: "Every part", lines: team.filter((l) => l.every) },
    { title: qa.kind ? SECTION[qa.kind] : "This type of part", lines: team.filter((l) => !l.every) },
    { title: "From the drawing", lines: qa.lines.filter((l) => l.from === "drawing") },
    { title: "This part only", lines: qa.lines.filter((l) => l.from === "part") },
  ].filter((s) => s.lines.length);
}

// One line: what to check, the size found on a measured one, Pass or Fail.
function LineRow({ line: l, answer, state, doing, onSet }: { line: QaLine; answer?: QaAnswer; state: boolean | null; doing: boolean; onSet: (patch: Partial<QaAnswer>) => void }) {
  return (
    <li className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-2.5 py-2 transition-colors ${state === true ? "border-emerald-500/50 bg-emerald-500/5" : state === false ? "border-rose-500/50 bg-rose-500/5" : "border-line"}`}>
      <span dir="auto" className="min-w-0 flex-1 basis-40 text-sm font-medium text-fg">
        {l.text}
        {l.nominal && l.nominal !== l.text && <span className="ms-1.5 font-mono text-xs font-normal text-muted tabular-nums">{l.nominal}</span>}
      </span>
      {doing && (
        <span className="ml-auto flex items-center gap-2">
          {l.measure && (
            <input
              value={answer?.value ?? ""}
              onChange={(e) => onSet({ value: e.target.value })}
              placeholder="Measured"
              inputMode="decimal"
              maxLength={60}
              aria-label={`What ${l.text} measured`}
              className="input h-9 w-28 font-mono text-sm tabular-nums pointer-coarse:h-11"
            />
          )}
          <span className="inline-flex overflow-hidden rounded-lg border border-line">
            <button type="button" aria-pressed={state === true} aria-label={`Pass: ${l.text}`} onClick={() => onSet({ pass: true })} className={`press h-9 px-3 text-sm font-semibold active:scale-[0.98] pointer-coarse:h-11 ${state === true ? "bg-emerald-500 text-white" : "text-fg-2 hover:bg-raised"}`}>
              Pass
            </button>
            <button type="button" aria-pressed={state === false} aria-label={`Fail: ${l.text}`} onClick={() => onSet({ pass: false })} className={`press h-9 border-l border-line px-3 text-sm font-semibold active:scale-[0.98] pointer-coarse:h-11 ${state === false ? "bg-rose-500 text-white" : "text-fg-2 hover:bg-raised"}`}>
              Fail
            </button>
          </span>
        </span>
      )}
    </li>
  );
}

// A line for this one part, kept for its next QAs too (and its spare copies').
export function AddLine({ partId, own, onAdded }: { partId: string; own: PartQa["own"]; onAdded: () => void }) {
  const [text, setText] = useState("");
  const [measure, setMeasure] = useState(false);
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
      <summary className="press flex min-h-10 cursor-pointer list-none items-center gap-2 px-3 text-sm font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="text-xs text-subtle transition-transform group-open:rotate-90">▶</span>
        This part&apos;s own lines <span className="font-mono text-xs font-normal text-subtle tabular-nums">{own.length}</span>
      </summary>
      <div className="space-y-2 px-3 pb-3">
        {own.map((o) => (
          <div key={o.id} className="flex items-center gap-2 text-sm">
            <span dir="auto" className="min-w-0 flex-1">
              {o.text}
              {o.measure && <span className="ml-1.5 text-xs text-subtle">measured</span>}
            </span>
            <button type="button" className="press h-8 w-8 rounded-md text-rose-600 hover:bg-raised active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9" aria-label={`Remove "${o.text}"`} disabled={pending} onClick={() => run(() => deletePartQaLine(o.id))}>
              ✕
            </button>
          </div>
        ))}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => addPartQaLine(partId, text, measure),
              () => {
                setText("");
                setMeasure(false);
              },
            );
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder="e.g. Slot fits the ½″ hex" className="input h-9 min-w-0 flex-1 basis-48 text-sm" />
          <label className="flex h-9 items-center gap-1.5 text-xs text-muted">
            <input type="checkbox" checked={measure} onChange={(e) => setMeasure(e.target.checked)} /> Measured
          </label>
          <button className="btn h-9 px-3 text-xs active:scale-[0.98]" disabled={pending || !text.trim()}>
            + Add
          </button>
        </form>
        {error && <p className="text-xs text-rose-600">{error}</p>}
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
          <span className={`font-semibold ${q.outcome === "approved" ? "text-emerald-600" : "text-rose-600"}`}>{OUTCOME_TEXT[q.outcome]}</span>
          {q.by && ` by ${q.by}`}, <LocalTime at={q.at} />
          {q.pieces && <span className="block">{`${q.pieces.failed} of ${q.pieces.of} failed`}</span>}
          {q.failed.length > 0 && <span className="block">Failed: {q.failed.join(", ")}</span>}
          {q.note && <span dir="auto" className="block">“{q.note}”</span>}
        </div>
      ))}
    </div>
  );
}
