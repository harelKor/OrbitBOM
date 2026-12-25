"use client";

import { useEffect, useRef } from "react";
import { ScrollRow } from "./ScrollRow";

// The row of steps on top of a work page (Shop Fab's machines, Orders, Inventory, CAD work): big
// buttons with a count, one picked at a time, the picked one always in view.
export type Step<T extends string> = { id: T; name: string; n?: number; data?: boolean; alert?: boolean };

export function Steps<T extends string>({ steps, value, onPick, label, redraw, fit = false }: { steps: Step<T>[]; value: T; onPick: (id: T) => void; label: string; redraw?: unknown; fit?: boolean }) {
  const picked = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // In braces: newer browsers answer scrollIntoView with a promise, which React refuses from an effect.
    picked.current?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [value, redraw]);
  // `fit`: a few steps that all show at once on a phone, the count over the name; more than four take two rows.
  if (fit)
    return (
      <div role="group" aria-label={label} className="grid gap-1.5 sm:flex sm:gap-2" style={{ gridTemplateColumns: `repeat(${steps.length > 4 ? 3 : steps.length}, minmax(0, 1fr))` }}>
        {steps.map((s) => {
          const on = s.id === value;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onPick(s.id)}
              aria-pressed={on}
              className={`press flex min-h-14 min-w-0 flex-col items-center justify-center rounded-2xl border-2 px-1 leading-tight active:scale-[0.98] sm:min-h-12 sm:flex-row-reverse sm:gap-2 sm:rounded-full sm:px-5 ${on ? "border-accent bg-accent text-white" : "border-line-strong bg-surface text-fg"}`}
            >
              {s.n !== undefined && <span className={`font-mono text-lg font-bold tabular-nums ${on ? "" : s.alert && s.n ? "text-rose-600 dark:text-rose-400" : "sm:text-muted"}`}>{s.n}</span>}
              <span translate={s.data ? "no" : undefined} className="text-[0.8125rem] font-bold whitespace-nowrap sm:text-base">
                {s.name}
              </span>
            </button>
          );
        })}
      </div>
    );
  return (
    <div role="group" aria-label={label}>
      <ScrollRow className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {steps.map((s) => {
          const on = s.id === value;
          return (
            <button
              key={s.id}
              ref={on ? picked : undefined}
              type="button"
              onClick={() => onPick(s.id)}
              aria-pressed={on}
              className={`press flex min-h-12 shrink-0 items-center gap-2 rounded-full border-2 px-4 text-base font-bold whitespace-nowrap active:scale-[0.98] ${on ? "border-accent bg-accent text-white" : "border-line-strong bg-surface text-fg"}`}
            >
              <span translate={s.data ? "no" : undefined}>{s.name}</span>
              {s.n !== undefined && (
                <span className={`font-mono tabular-nums ${on ? "text-white" : s.alert && s.n ? "text-rose-600 dark:text-rose-400" : "text-muted"}`}>{s.n}</span>
              )}
            </button>
          );
        })}
      </ScrollRow>
    </div>
  );
}

// The dashed box a step shows when nothing waits in it.
export function Nothing({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-base text-muted">{children}</p>;
}
