"use client";

import { useState } from "react";
import { Dialog } from "@/components/Dialog";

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
