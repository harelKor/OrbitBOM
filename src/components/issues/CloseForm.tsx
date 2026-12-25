"use client";

import { useState } from "react";
import { Chip } from "@/components/ui/Chip";
import { Notice } from "@/components/ui/Notice";
import { CAUSES, CHANGES, closeProblem, MAX_TEXT, type CauseKind, type ChangeKind, type Closing, type IssueKind } from "@/lib/issues/rules";

// Why it broke and what we change: what closes a fixed issue, and what Lessons keeps.
export function CloseForm({ kind, busy, onClose }: { kind: IssueKind; busy: boolean; onClose: (c: Closing) => void }) {
  const [causeKind, setCauseKind] = useState<CauseKind | null>(null);
  const [cause, setCause] = useState("");
  const [change, setChange] = useState<ChangeKind | null>(null);
  const [lesson, setLesson] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    if (!change) return setError(kind === "broke" && !causeKind ? "Pick why it broke. Not known is fine too." : "Pick what we change.");
    const c = { causeKind, cause, change, lesson };
    const problem = closeProblem(kind, c);
    setError(problem);
    if (!problem) onClose(c);
  };
  return (
    <form
      className="space-y-3 rounded-xl border border-line-strong bg-raised/40 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {kind === "broke" && (
        <>
          <h3 className="text-sm font-semibold">Why did it break?</h3>
          <div className="flex flex-wrap gap-2">
            {CAUSES.map((c) => (
              <Chip key={c.key} on={causeKind === c.key} onClick={() => setCauseKind(c.key)}>
                {c.label}
              </Chip>
            ))}
          </div>
          <textarea dir="auto" className="input w-full" rows={2} maxLength={MAX_TEXT} value={cause} onChange={(e) => setCause(e.target.value)} placeholder="More about why (optional)" aria-label="More about why (optional)" />
        </>
      )}
      <h3 className="text-sm font-semibold">What do we change?</h3>
      <div className="flex flex-wrap gap-2">
        {CHANGES.map((c) => (
          <Chip key={c.key} on={change === c.key} onClick={() => setChange(c.key)}>
            {c.label}
          </Chip>
        ))}
      </div>
      <textarea
        dir="auto"
        className="input w-full"
        rows={2}
        maxLength={MAX_TEXT}
        value={lesson}
        onChange={(e) => setLesson(e.target.value)}
        placeholder={change === "nothing" ? "Why nothing changes" : change === "stronger" ? "How (optional)" : "What we do from now on"}
        aria-label="What do we change?"
      />
      {change === "stronger" && <p className="text-xs text-muted">Closing it writes a CAD comment asking for it.</p>}
      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" disabled={busy} className="btn-primary min-h-11 w-full justify-center active:scale-[0.98]">
        Close the issue
      </button>
    </form>
  );
}
