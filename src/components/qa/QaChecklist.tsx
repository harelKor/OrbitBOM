"use client";

import { useEffect, useState, useTransition } from "react";
import { addPartQaLine, deletePartQaLine, submitPartQa } from "@/app/(app)/qa-actions";
import { Dialog } from "@/components/Dialog";
import { partTitle, type CardPart } from "@/components/bom/types";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { approveBlocker, type QaAnswer, type QaOutcome } from "@/lib/qa/checklist";
import type { PartQa } from "@/lib/qa/qa";
import { safeAction } from "@/lib/safeAction";
import { usePermissions } from "@/components/shell/ModeContext";

// The QA window (Harel, 2026-12-17): the part's checklist (lib/qa/checklist.ts), each line Pass or
// Fail, a measured line with the size found. Approve shows once every line passed; a failed line
// (or a note) offers Reproduction (make it again from zero) or Secondary Production (change it,
// then release again), the checker's choice. Opened by the big check on a Ready for QA card.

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
  const [error, setError] = useState<string | null>(null);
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
  const blocker = qa ? approveBlocker(lines, answers) : "…";
  const send = (outcome: QaOutcome) =>
    start(async () => {
      setError(null);
      const r = await safeAction(() => submitPartQa(part.id, answers, outcome, note.trim() || null));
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
            <p className="text-sm text-muted">
              {doing
                ? `${qa.stage === "final" ? "Final QA" : qa.stage === "bought" ? "Arrival QA" : `QA ${qa.stage}`}, ×${part.quantity}. Every line must pass to approve it.`
                : qa.waiting
                  ? "Waiting for CAD's QA. The lines it is checked against:"
                  : "Not waiting for QA now. Its next QA checks these lines (a drawing's marks at the final QA):"}
            </p>
            {lines.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line-strong p-4 text-center text-sm text-muted">No checklist lines for this part yet. Settings → QA checklists, its drawing&apos;s &ldquo;Check at QA&rdquo; marks or a line of its own add them.</p>
            ) : (
              <ol className="space-y-2">
                {lines.map((l, i) => {
                  const a = answers[l.key];
                  const state = picked.has(l.key) ? a.pass : null;
                  return (
                    <li key={l.key} className={`rounded-lg border p-2.5 transition-colors ${state === true ? "border-emerald-500/50 bg-emerald-500/5" : state === false ? "border-rose-500/50 bg-rose-500/5" : "border-line"}`}>
                      <div className="flex items-start gap-2">
                        <span className="mt-0.5 w-5 shrink-0 text-center font-mono text-xs text-subtle tabular-nums">{i + 1}</span>
                        <span dir="auto" className="min-w-0 flex-1 text-sm font-medium text-fg">
                          {l.text}
                          {l.from !== "list" && <span className="ml-1.5 rounded-full bg-sky-500/10 px-1.5 py-0.5 align-middle text-[0.6875rem] font-semibold text-accent">{l.from === "drawing" ? "Drawing" : "This part"}</span>}
                        </span>
                      </div>
                      {doing && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 pl-7">
                        {l.measure && (
                          <input
                            value={a?.value ?? ""}
                            onChange={(e) => set(l.key, { value: e.target.value })}
                            placeholder={l.nominal ? `Measured (drawing ${l.nominal})` : "Measured"}
                            inputMode="decimal"
                            maxLength={60}
                            aria-label={`What ${l.text} measured`}
                            className="input h-9 w-48 max-w-full font-mono tabular-nums"
                          />
                        )}
                        <span className="ml-auto inline-flex overflow-hidden rounded-lg border border-line">
                          <button type="button" aria-pressed={state === true} onClick={() => set(l.key, { pass: true })} className={`press h-9 px-3 text-sm font-semibold active:scale-[0.98] ${state === true ? "bg-emerald-500 text-white" : "text-fg-2 hover:bg-raised"}`}>
                            ✓ Pass
                          </button>
                          <button type="button" aria-pressed={state === false} onClick={() => set(l.key, { pass: false })} className={`press h-9 border-l border-line px-3 text-sm font-semibold active:scale-[0.98] ${state === false ? "bg-rose-500 text-white" : "text-fg-2 hover:bg-raised"}`}>
                            ✗ Fail
                          </button>
                        </span>
                      </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
            {canReview && <AddLine partId={part.id} onAdded={reload} own={qa.own} />}
            {doing && (
              <>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder="Note (what's wrong, what to change)" className="input w-full resize-none text-sm" />
            {error && <Notice tone="error">{error}</Notice>}
            <div className="space-y-2">
              <button type="button" className="btn btn-primary h-11 w-full justify-center text-base active:scale-[0.98]" disabled={pending || !!blocker} onClick={() => send("approved")} title={blocker ?? undefined}>
                ✓ Approve: {checkTo}
              </button>
              {blocker && lines.length > 0 && <p className="text-center text-xs text-subtle">{blocker}</p>}
              {(lines.some((l) => picked.has(l.key) && !answers[l.key].pass) || note.trim()) && (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className="btn h-11 flex-col justify-center gap-0 border-rose-500/50 text-rose-600 active:scale-[0.98]" disabled={pending} onClick={() => send("Reproduction")}>
                    <span className="text-sm font-semibold">Reproduction</span>
                    <span className="text-[0.6875rem] text-muted">Make it again from zero</span>
                  </button>
                  <button type="button" className="btn h-11 flex-col justify-center gap-0 border-orange-500/50 text-orange-600 active:scale-[0.98]" disabled={pending} onClick={() => send("Secondary Production")}>
                    <span className="text-sm font-semibold">Secondary Production</span>
                    <span className="text-[0.6875rem] text-muted">Change it, then release</span>
                  </button>
                </div>
              )}
            </div>
              </>
            )}
            <LastQas last={qa.last} />
          </>
        )}
      </div>
    </Dialog>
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

const OUTCOME_TEXT: Record<QaOutcome, string> = { approved: "Approved", Reproduction: "Reproduction", "Secondary Production": "Secondary Production" };

export function LastQas({ last }: { last: PartQa["last"] }) {
  if (!last.length) return null;
  return (
    <div className="space-y-1.5 border-t border-line pt-3">
      <div className="label">Earlier QAs</div>
      {last.map((q, i) => (
        <div key={i} className="text-xs text-muted">
          <span className={`font-semibold ${q.outcome === "approved" ? "text-emerald-600" : "text-rose-600"}`}>{OUTCOME_TEXT[q.outcome]}</span>
          {q.by && ` by ${q.by}`}, <LocalTime at={q.at} />
          {q.failed.length > 0 && <span className="block">Failed: {q.failed.join(", ")}</span>}
          {q.note && <span dir="auto" className="block">“{q.note}”</span>}
        </div>
      ))}
    </div>
  );
}
