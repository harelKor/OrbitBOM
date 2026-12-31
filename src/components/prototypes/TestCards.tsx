"use client";

import { useState, useTransition } from "react";
import { saveTest, startTestPhoto } from "@/app/(app)/prototype-actions";
import { Dialog } from "@/components/Dialog";
import { PhotoButtons } from "@/components/inventory/photo";
import { usePermissions } from "@/components/shell/ModeContext";
import { Badge, type Tone } from "@/components/ui/Badge";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { askConfirm } from "@/components/ui/useConfirm";
import { TEST_TEXT_MAX, TEST_VERDICTS, VERDICT_LABEL, type PrototypeTest, type TestFields, type TestVerdict } from "@/lib/prototypes/tests";
import { safeAction } from "@/lib/safeAction";

// A prototype's tests (Harel, 2026-12-31): what we asked, what changed, what happened. Written on a
// phone beside it: the question before the test, the result with one of three big buttons after.
// The newest is open; the ones before it are one press away.

const TONE: Record<TestVerdict, Tone> = { works: "ok", doesnt: "bad", again: "warn" };
const ON: Record<TestVerdict, string> = { works: "bg-emerald-600 text-white", doesnt: "bg-rose-600 text-white", again: "bg-amber-400 text-amber-950" };

export function TestCards({ systemId, tests }: { systemId: string; tests: PrototypeTest[] }) {
  const { canWork } = usePermissions();
  const [editing, setEditing] = useState<PrototypeTest | "new" | null>(null);
  const [newest, ...earlier] = tests;
  if (!newest && !canWork) return null;
  const card = (t: PrototypeTest) => <TestCard key={t.id} test={t} onEdit={canWork ? () => setEditing(t) : undefined} />;
  return (
    <section aria-label="Tests" className="space-y-2">
      <div className="flex items-center gap-3">
        <h2 className="flex-1 text-lg font-semibold">Tests</h2>
        {canWork && (
          <button type="button" className={`${newest && !newest.verdict ? "btn" : "btn-primary"} min-h-11 active:scale-[0.98]`} onClick={() => setEditing("new")}>
            + New test
          </button>
        )}
      </div>
      {newest ? card(newest) : <p className="text-sm text-muted">No tests yet. Write what you want to find out before you try it.</p>}
      {earlier.length > 0 && (
        <details className="group">
          <summary className="press flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="text-xs text-subtle transition-transform group-open:rotate-90">▶</span>
            {earlier.length === 1 ? "1 earlier test" : `${earlier.length} earlier tests`}
          </summary>
          <div className="space-y-2">{earlier.map(card)}</div>
        </details>
      )}
      {editing && <TestForm key={editing === "new" ? "new" : editing.id} systemId={systemId} test={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function TestCard({ test: t, onEdit }: { test: PrototypeTest; onEdit?: () => void }) {
  const words = "whitespace-pre-wrap [overflow-wrap:anywhere]";
  return (
    <article className="panel flex flex-wrap items-start gap-3 p-4">
      <div className="min-w-0 flex-1 basis-56 space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {t.verdict ? <Badge tone={TONE[t.verdict]} size="md">{VERDICT_LABEL[t.verdict]}</Badge> : <Badge size="md">Not tested yet</Badge>}
          <LocalTime at={t.at} />
          {t.by && <span translate="no">{t.by}</span>}
        </div>
        <h3 translate="no" dir="auto" className={`font-semibold ${words}`}>{t.question}</h3>
        {t.changed && (
          <div className="text-sm">
            <span className="label">What changed</span>
            <p translate="no" dir="auto" className={words}>{t.changed}</p>
          </div>
        )}
        {t.result && (
          <div className="text-sm">
            <span className="label">Result</span>
            <p translate="no" dir="auto" className={words}>{t.result}</p>
          </div>
        )}
        {onEdit && (
          <button type="button" className={`${t.verdict ? "btn" : "btn-primary"} min-h-11 active:scale-[0.98]`} onClick={onEdit}>
            {t.verdict ? "Edit" : "Write the result"}
          </button>
        )}
      </div>
      {t.photoUrl && (
        <a href={t.photoUrl} target="_blank" rel="noreferrer" title="Open the photo" className="press shrink-0 active:scale-[0.98]">
          {/* eslint-disable-next-line @next/next/no-img-element -- a signed link to our own storage */}
          <img src={t.photoUrl} alt="Photo of the test" loading="lazy" className="h-28 w-28 rounded-lg object-cover sm:h-36 sm:w-36" />
        </a>
      )}
    </article>
  );
}

const EMPTY: TestFields = { question: "", changed: null, result: null, verdict: null, photoKey: null };

function TestForm({ systemId, test, onClose }: { systemId: string; test: PrototypeTest | null; onClose: () => void }) {
  const before: TestFields = test ?? EMPTY;
  const [id] = useState(() => test?.id ?? crypto.randomUUID());
  const [now, setNow] = useState<TestFields>(before);
  const [preview, setPreview] = useState<string | null>(test?.photoUrl ?? null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const put = (change: Partial<TestFields>) => setNow((n) => ({ ...n, ...change }));
  // Only what changed here is sent: someone else may be writing on the same card.
  const changed = Object.fromEntries((Object.keys(EMPTY) as (keyof TestFields)[]).filter((k) => (now[k] || null) !== (before[k] || null)).map((k) => [k, now[k]]));
  const dirty = Object.keys(changed).length > 0;
  const save = () =>
    start(async () => {
      setError(null);
      const r = dirty ? await safeAction(() => saveTest(systemId, id, !test, changed)) : {};
      if (r.error) setError(r.error);
      else onClose();
    });
  const close = async () => {
    if (!dirty || (await askConfirm({ title: "Close without saving your changes?", body: "Your unsaved edits are lost.", confirm: "Discard", danger: true }))) onClose();
  };
  const field = (k: "question" | "changed" | "result", label: string, placeholder: string, rows: number) => (
    <label className="block text-sm text-muted">
      {label}
      <textarea value={now[k] ?? ""} onChange={(e) => put({ [k]: e.target.value })} rows={rows} maxLength={TEST_TEXT_MAX} dir="auto" placeholder={placeholder} className="input mt-1 w-full resize-none text-base text-fg" />
    </label>
  );
  return (
    <Dialog open onClose={close} title={test ? "Test" : "New test"} sheet guard={dirty}>
      <div className="space-y-3">
        {field("question", "Question", "e.g. Does it hold the ball when it drives?", 2)}
        {field("changed", "What changed", "What is different from the last test", 2)}
        {field("result", "Result", "What happened", 3)}
        {preview ? (
          <div className="relative w-fit">
            {/* eslint-disable-next-line @next/next/no-img-element -- the phone's own picture */}
            <img src={preview} alt="" className="h-28 w-28 rounded-lg object-cover" />
            <button
              type="button"
              aria-label="Remove photo"
              onClick={() => {
                setPreview(null);
                put({ photoKey: null });
              }}
              className="press absolute -top-2 -right-2 flex h-9 w-9 items-center justify-center rounded-full bg-surface text-fg shadow-md active:scale-[0.98]"
            >
              ✕
            </button>
          </div>
        ) : (
          <PhotoButtons
            startUpload={startTestPhoto}
            onPhoto={(p) => {
              setPreview(p.preview);
              put({ photoKey: p.key });
            }}
          />
        )}
        <div role="group" aria-label="Does it work?" className="grid grid-cols-3 gap-2">
          {TEST_VERDICTS.map((v) => (
            <button key={v} type="button" aria-pressed={now.verdict === v} onClick={() => put({ verdict: now.verdict === v ? null : v })} className={`press min-h-12 rounded-lg text-base font-semibold active:scale-[0.98] ${now.verdict === v ? ON[v] : "bg-raised text-fg-2"}`}>
              {VERDICT_LABEL[v]}
            </button>
          ))}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <button type="button" className="btn-primary min-h-12 w-full justify-center text-base active:scale-[0.98]" disabled={pending || !now.question.trim()} onClick={save}>
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
    </Dialog>
  );
}
