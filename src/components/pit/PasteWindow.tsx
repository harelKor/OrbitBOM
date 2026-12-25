"use client";

import { useId, useMemo, useState, useTransition } from "react";
import { pastePitLines } from "@/app/(app)/pit/actions";
import { Dialog } from "@/components/Dialog";
import { parsePaste } from "@/lib/pit/paste";
import type { PitList } from "@/lib/pit/stages";
import { safeAction } from "@/lib/safeAction";

// Many lines at once from the team's old Drive list: copy its name and quantity columns, pick the
// heading, one line per row.
export function PasteWindow({ eventId, list, sections, onClose }: { eventId: string; list: PitList; sections: string[]; onClose: () => void }) {
  const id = useId();
  const [section, setSection] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const lines = useMemo(() => parsePaste(text), [text]);
  const add = () =>
    start(async () => {
      const r = await safeAction(() => pastePitLines(eventId, list, section, text));
      if (r.error) setError(r.error);
      else onClose();
    });
  return (
    <Dialog open onClose={onClose} title="Paste from a sheet" sheet wide>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <label className="block">
          <span className="label">Heading</span>
          <input className="input" dir="auto" list={id} value={section} maxLength={80} onChange={(e) => setSection(e.target.value)} />
          <datalist id={id} translate="no">
            {sections.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        <label className="block">
          <span className="label">Rows: the name, then the quantity</span>
          <textarea className="input h-40 font-mono" dir="auto" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {lines.length > 0 && (
          <ul translate="no" className="max-h-48 divide-y divide-line overflow-y-auto rounded-lg border border-line text-sm">
            {lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-3 px-3 py-1.5">
                <span dir="auto" className="min-w-0 truncate">
                  {l.name}
                </span>
                <span dir="auto" className="shrink-0 text-muted">
                  {l.amount}
                </span>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
        <button type="submit" className="btn-primary min-h-11" disabled={busy || !lines.length}>
          {lines.length === 1 ? "Add 1 line" : `Add ${lines.length} lines`}
        </button>
      </form>
    </Dialog>
  );
}
