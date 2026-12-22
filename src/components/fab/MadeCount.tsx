"use client";

import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { useLongPress } from "@/components/ui/longPress";

// Count by typing on To Fab (audit 2026-12-20 §2.8): a held "+" or a tap on "3/24" opens this
// window to type how many are made at the machine the part is at, instead of 24 taps. The card
// sends the difference from what it shows as an `add` (fabSteps' setMade), never a total, so two
// phones counting the same part both count.
export function MadeCountWindow({ made, full, machine, title, onSave, onClose }: { made: number; full: number; machine: string | null; title: string; onSave: (n: number) => void; onClose: () => void }) {
  const [text, setText] = useState(String(made));
  const n = Number(text);
  const valid = text.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= full;
  const save = (value: number) => {
    if (value !== made) onSave(value);
    onClose();
  };
  return (
    <Dialog open onClose={onClose} title={<span translate="no">{title}</span>} compact>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) save(n);
        }}
      >
        <label className="block text-sm text-muted">
          {machine ? `How many are made at ${machine}?` : "How many are made?"}
          <span className="mt-1.5 flex items-center gap-2">
            <input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ""))}
              onFocus={(e) => e.currentTarget.select()}
              inputMode="numeric"
              pattern="[0-9]*"
              enterKeyHint="done"
              aria-label="Made"
              className="input h-11 w-24 text-center font-mono text-lg font-bold tabular-nums"
            />
            <span className="font-mono text-lg font-bold text-muted tabular-nums">/ {full}</span>
          </span>
        </label>
        {!valid && text.trim() !== "" && <p className="text-xs text-red-500">{`Between 0 and ${full}.`}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {made < full && (
            <button type="button" className="btn h-10 px-3 tabular-nums active:scale-[0.98]" onClick={() => save(full)}>
              {`All ${full}`}
            </button>
          )}
          <button type="submit" disabled={!valid} className="btn btn-primary h-10 px-4 active:scale-[0.98] disabled:opacity-50">
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

// A held "+" (finger or mouse) opens the typed count; a plain tap still counts one.
export function useHoldToType(open: () => void, enabled: boolean) {
  return useLongPress<true>({ find: () => true, onHold: open, enabled, mouse: true });
}
