"use client";

import { useRef, useState } from "react";

// A short field typed over (a number, a section's digits): what's typed shows as typed ("0", "05")
// until the field is left (or Enter), which commits it; Esc puts it back. `onLive`: each keystroke.
export function TypedInput({ label, value, max, title, className, onLive, onCommit }: { label: string; value: string; max: number; title: string; className: string; onLive?: (v: string) => void; onCommit: (v: string) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  const undo = useRef<string | null>(null);
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      value={typing ?? value}
      title={title}
      onFocus={(e) => {
        setTyping(e.target.value);
        undo.current = e.target.value;
        e.target.select();
      }}
      onChange={(e) => {
        const v = e.target.value.replace(/\D/g, "").slice(0, max);
        setTyping(v);
        onLive?.(v);
      }}
      onKeyDown={(e) => {
        // Without its keypress, so the Enter doesn't also answer the confirm the commit may open.
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape" && undo.current !== null) {
          e.preventDefault();
          e.stopPropagation();
          onLive?.(undo.current);
          setTyping(undo.current);
          undo.current = null;
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        const v = typing;
        const was = undo.current;
        setTyping(null);
        undo.current = null;
        if (v !== null && was !== null && v !== was) onCommit(v);
      }}
      className={className}
    />
  );
}
