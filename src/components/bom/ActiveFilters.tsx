"use client";

import { Popover } from "./Popover";

// Filters you can see (Harel, 2026-12-31): the BOM toolbar's filters hide under ⋯ when the line is
// short, so what is on is said under it as chips, each with its ×; a filter that leaves nothing says
// so with Clear filters; and Status takes several values.

export type FilterChip = { key: string; label: string; team?: boolean /* team data: never translated */; clear: () => void };

const chip = "press inline-flex min-h-8 max-w-full items-center gap-1 rounded-full border border-accent/60 bg-accent/10 py-0.5 pr-1 pl-3 text-xs font-medium text-fg active:scale-[0.98] pointer-coarse:min-h-9";

export function FilterChips({ chips, onClearAll }: { chips: FilterChip[]; onClearAll: () => void }) {
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map((c) => (
        <button key={c.key} type="button" className={chip} onClick={c.clear} title="Remove this filter">
          <span dir="auto" translate={c.team ? "no" : undefined} className="min-w-0 truncate">
            {c.label}
          </span>
          <span aria-label="Remove" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-fg">
            ✕
          </span>
        </button>
      ))}
      {chips.length > 1 && (
        <button type="button" className="press min-h-8 px-1.5 text-xs text-muted hover:text-fg pointer-coarse:min-h-9" onClick={onClearAll}>
          Clear filters
        </button>
      )}
    </div>
  );
}

// What an empty list says when its filters left nothing.
export function NoMatch({ onClear }: { onClear: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-4 py-10 text-center">
      <p className="text-sm text-muted">No parts match these filters.</p>
      <button type="button" className="btn min-h-11 active:scale-[0.98]" onClick={onClear}>
        Clear filters
      </button>
    </div>
  );
}

// Status, any number of them: a tap adds or takes one, the list stays open.
export function StatusFilter({ options, value, onChange, className }: { options: { value: string; label: string }[]; value: readonly string[]; onChange: (next: string[]) => void; className: string }) {
  const shown = value.length === 1 ? (options.find((o) => o.value === value[0])?.label ?? value[0]) : null;
  return (
    <Popover
      triggerClassName={className}
      trigger={
        value.length === 0 ? (
          "All statuses"
        ) : shown ? (
          <span translate="no">{shown}</span>
        ) : (
          <span className="tabular-nums">{`${value.length} statuses`}</span>
        )
      }
    >
      {() => (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-1">
          <button type="button" className="press flex min-h-9 items-center gap-2 rounded-lg px-2.5 text-left text-sm text-muted hover:bg-raised" disabled={!value.length} onClick={() => onChange([])}>
            All statuses
          </button>
          {options.map((o) => {
            const on = value.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                role="menuitemcheckbox"
                aria-checked={on}
                className="press flex min-h-9 items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-raised pointer-coarse:min-h-11"
                onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
              >
                <span className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border text-[0.6875rem] font-bold ${on ? "border-accent bg-accent text-white" : "border-line-strong"}`}>{on ? "✓" : ""}</span>
                <span translate="no">{o.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </Popover>
  );
}
