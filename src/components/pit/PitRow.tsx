"use client";

import { memo } from "react";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import type { PitLine } from "@/lib/data/pit";
import { STAGES, type Stage } from "@/lib/pit/stages";
import { SpareNote } from "./SpareNote";

// One line of the list: a tap on it opens its window, a tap on a tick box ticks it. A phone shows one
// box, for the stage picked at the top; a wider screen shows all three.
export const PitRow = memo(function PitRow({ line, stage, canTick, onOpen, onTick }: { line: PitLine; stage: Stage; canTick: boolean; onOpen: (key: string) => void; onTick: (line: PitLine, what: Stage) => void }) {
  const picture = line.photoUrl ?? line.thumbUrl;
  const done = !!line.ticks[stage];
  return (
    <li className="flex items-center gap-2 border-b border-line-strong py-1 pr-1 pl-3 last:border-b-0">
      <button type="button" onClick={() => (canTick ? onTick(line, stage) : onOpen(line.key))} className="press flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-md text-left active:scale-[0.98]">
        {picture && (
          <span className="thumb-well flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md">
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links */}
            <img src={picture} alt="" loading="lazy" className={`h-full w-full ${line.photoUrl ? "object-cover" : "object-contain p-0.5"}`} />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span dir="auto" translate="no" className={`min-w-0 truncate text-sm font-semibold ${done ? "text-muted" : "text-fg"}`} title={line.name}>
              {line.name}
            </span>
            {line.amount && (
              <span dir="auto" translate="no" className="shrink-0 text-sm text-fg-2 tabular-nums">
                {/^\d+$/.test(line.amount) ? `×${line.amount}` : line.amount}
              </span>
            )}
          </span>
          {line.box && (
            <span dir="auto" translate="no" className="block truncate text-xs text-muted">
              {line.box}
            </span>
          )}
          {line.spare && <SpareNote spare={line.spare} />}
        </span>
      </button>
      {STAGES.map((s) => (
        <span key={s.key} className={`w-20 shrink-0 justify-center ${s.key === stage ? "flex" : "hidden sm:flex"}`}>
          <TickBox tick={line.ticks[s.key]} label={s.label} disabled={!canTick} onClick={() => onTick(line, s.key)} />
        </span>
      ))}
      <button type="button" aria-label="Details" title="Details" onClick={() => onOpen(line.key)} className="press flex h-11 w-9 shrink-0 items-center justify-center rounded-md text-muted hover:text-fg active:scale-[0.98]">
        <Icon name="more" className="h-5 w-5" />
      </button>
    </li>
  );
});

function TickBox({ tick, label, disabled, onClick }: { tick: { by: string | null } | undefined; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={!!tick}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="press group flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-md active:scale-[0.98]"
    >
      <span className={`flex h-6 w-6 items-center justify-center rounded border transition-colors duration-150 ${tick ? "border-accent bg-accent text-white" : "border-line-strong bg-surface group-enabled:group-hover:border-accent/50"}`}>
        {tick && <CheckIcon className="h-4 w-4" />}
      </span>
      {tick?.by && (
        <span translate="no" dir="auto" className="max-w-full truncate text-[0.6875rem] leading-none text-muted">
          {tick.by.split(" ")[0]}
        </span>
      )}
    </button>
  );
}
