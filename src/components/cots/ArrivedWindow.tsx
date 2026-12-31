"use client";

import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { StepButton } from "@/components/ui/Stepper";

// Asked when an order of more than one is set In Stock (2026-12-24): a delivery often comes in two
// boxes. Everything by default, one tap; fewer go on the shelf and the rest stays In Route.
export function ArrivedWindow({ title, total, onSave, onClose }: { title: string; total: number; onSave: (came: number) => void; onClose: () => void }) {
  const [text, setText] = useState(String(total));
  const n = Number(text);
  const valid = text !== "" && n >= 1 && n <= 100000;
  return (
    <Dialog open onClose={onClose} title={<span translate="no">{title}</span>} compact>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!valid) return;
          onSave(n);
          onClose();
        }}
      >
        <label className="block text-sm text-muted">
          How many arrived?
          <span className="mt-1.5 flex items-center gap-2">
            <input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value.replace(/[^\d]/g, ""))}
              onFocus={(e) => e.currentTarget.select()}
              inputMode="numeric"
              enterKeyHint="done"
              aria-label="How many arrived?"
              className="input h-11 w-24 text-center font-mono text-lg font-bold tabular-nums"
            />
            <span className="font-mono text-lg font-bold text-muted tabular-nums">/ {total}</span>
          </span>
        </label>
        {valid && n < total && <p className="text-sm text-fg-2">{`The other ${total - n} stay In Route.`}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn h-10 px-3 active:scale-[0.98]" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={!valid} className="btn btn-primary h-10 px-4 active:scale-[0.98] disabled:opacity-50">
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

// A cart, or several picked cards, set In Stock: everything in one tap, or how many of each came. What
// didn't come stays on its way.
export function ArrivedLinesWindow({
  title,
  note = "Or set how many of each came. The rest stays on order.",
  lines,
  onAll,
  onSave,
  onClose,
}: {
  title: string | null;
  note?: string;
  lines: { key: string; title: string; total: number }[];
  onAll: () => void;
  onSave: (came: Map<string, number>) => void;
  onClose: () => void;
}) {
  const [came, setCame] = useState(() => new Map(lines.map((l) => [l.key, l.total])));
  const all = lines.every((l) => came.get(l.key) === l.total);
  const none = lines.every((l) => !came.get(l.key));
  const set = (l: { key: string; total: number }, n: number) => setCame((m) => new Map(m).set(l.key, Math.max(0, Math.min(l.total, n))));
  const finish = (run: () => void) => {
    run();
    onClose();
  };
  return (
    <Dialog open onClose={onClose} title={title ? <span translate="no">{title}</span> : "What arrived?"} sheet>
      <div className="space-y-3">
        <button type="button" className="btn-primary min-h-12 w-full justify-center text-base active:scale-[0.98]" onClick={() => finish(onAll)}>
          All of it came
        </button>
        <p className="text-sm text-muted">{note}</p>
        <ul className="max-h-[45vh] divide-y divide-line overflow-y-auto overscroll-contain rounded-xl border border-line">
          {lines.map((l) => (
            <li key={l.key} className="flex flex-wrap items-center justify-end gap-2 px-3 py-2">
              <span dir="auto" translate="no" className="min-w-0 flex-1 basis-full text-sm font-semibold break-words text-fg sm:basis-0">{l.title}</span>
              <StepButton step={-1} disabled={!came.get(l.key)} onClick={() => set(l, (came.get(l.key) ?? 0) - 1)} />
              <input
                value={came.get(l.key) ?? 0}
                onChange={(e) => set(l, Number(e.target.value.replace(/[^\d]/g, "")))}
                onFocus={(e) => e.currentTarget.select()}
                inputMode="numeric"
                aria-label="How many arrived?"
                className="input h-10 w-14 px-1 text-center font-mono font-bold tabular-nums"
              />
              <span className="shrink-0 font-mono text-sm text-muted tabular-nums">/ {l.total}</span>
              <StepButton step={1} disabled={(came.get(l.key) ?? 0) >= l.total} onClick={() => set(l, (came.get(l.key) ?? 0) + 1)} />
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn h-10 px-3 active:scale-[0.98]" onClick={onClose}>
            Cancel
          </button>
          <button type="button" disabled={all || none} className="btn btn-primary h-10 px-4 active:scale-[0.98] disabled:opacity-50" onClick={() => finish(() => onSave(came))}>
            Save
          </button>
        </div>
      </div>
    </Dialog>
  );
}
