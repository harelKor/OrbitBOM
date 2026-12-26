"use client";

import { Dialog } from "@/components/Dialog";
import { keptInLabel } from "@/lib/parts/keptIn";

// After parts moved to QA (Harel, 2026-12-26): are they in their system's QA drawer? Yes sets it; "Not
// yet", or closing it, leaves them in To organise.
export function QaDrawerWindow({ systems, onYes, onClose }: { systems: { name: string; count: number }[]; onYes: () => void; onClose: () => void }) {
  const btn = "min-h-12 w-full justify-center text-base font-bold active:scale-[0.98]";
  const one = systems.length === 1;
  return (
    <Dialog open onClose={onClose} title={one ? `In ${keptInLabel("qa", systems[0].name)}?` : "In their QA drawers?"}>
      <div className="space-y-2">
        {!one && (
          <ul className="space-y-1 pb-1 text-sm text-fg-2">
            {systems.map((s) => (
              <li key={s.name} className="flex justify-between gap-3">
                <span>{keptInLabel("qa", s.name)}</span>
                <span className="font-mono tabular-nums">{s.count}</span>
              </li>
            ))}
          </ul>
        )}
        <button type="button" autoFocus className={`btn-primary ${btn}`} onClick={onYes}>
          Yes
        </button>
        <button type="button" className={`btn ${btn}`} onClick={onClose}>
          Not yet
        </button>
      </div>
    </Dialog>
  );
}
