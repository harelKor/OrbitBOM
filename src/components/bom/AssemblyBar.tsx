"use client";

import { useState } from "react";
import type { PartChanges } from "@/lib/parts/changes";
import { isDone } from "@/lib/status";
import { isInRobot } from "@/lib/assembly/inRobot";
import type { CardPart } from "./types";

// The select bars for assembly and spares (Harel, 2026-12-13):
// - Send to assembly: the picked done parts wait at the assembly table (Kit list's Already at assembly);
// - In Robot: every copy of the picked parts is in the robot (or none, Out of robot);
// - Spare (Robot A, admins): how many spares each picked part needs, on top of its quantity.
// Parts not done yet are left as they are (the server checks too); the bar says how many.
export type AssemblyMode = "assembly" | "inrobot" | "spare";

const BIG = "[&_.btn]:h-10 [&_.btn]:text-base [&_.btn]:whitespace-nowrap [&_.btn-primary]:h-10 [&_.btn-primary]:px-4 [&_.btn-primary]:text-base [&_.input]:h-10 [&_.input]:text-base";

export function AssemblyBar({
  mode,
  selected,
  total,
  onApply,
  onSelectAll,
  onDone,
}: {
  mode: AssemblyMode;
  selected: CardPart[];
  total: number;
  onApply: (ids: string[], changes: PartChanges) => void;
  onSelectAll: () => void;
  onDone: () => void;
}) {
  const [spares, setSpares] = useState("1");
  const done = selected.filter((p) => isDone(p) && !p.spareOf);
  const skipped = mode === "spare" ? selected.filter((p) => p.spareOf).length : selected.length - done.length;
  const ids = (mode === "spare" ? selected.filter((p) => !p.spareOf) : done).map((p) => p.id);
  const n = Number(spares);
  const sparesOk = Number.isInteger(n) && n >= 0 && n <= 999;
  const apply = (changes: PartChanges) => {
    if (ids.length) onApply(ids, changes);
  };
  return (
    <div className="fixed bottom-0 left-[var(--shell-left)] right-[var(--shell-right)] z-40 border-t-[3px] border-accent/60 bg-surface/95 px-4 py-2 shadow-[0_-10px_28px_-12px_rgba(17,19,24,0.35)] backdrop-blur">
      <div className={`mx-auto flex max-w-6xl flex-wrap items-center gap-2 text-base ${BIG}`}>
        <span className="text-lg font-semibold whitespace-nowrap tabular-nums">{selected.length} selected</span>
        {skipped > 0 && (
          <span className="text-sm text-subtle tabular-nums">
            {mode === "spare" ? `${skipped} spare ${skipped === 1 ? "copy" : "copies"} left out` : `${skipped} not in stock yet, left out`}
          </span>
        )}
        {mode === "assembly" && (
          <>
            <button className="btn-primary active:scale-[0.98]" disabled={!ids.length} onClick={() => apply({ sendToAssembly: true })}>
              Send to assembly
            </button>
            <button className="btn active:scale-[0.98]" disabled={!done.some((p) => p.assemblySentAt)} onClick={() => apply({ sendToAssembly: false })}>
              Take off assembly
            </button>
          </>
        )}
        {mode === "inrobot" && (
          <>
            <button className="btn-primary active:scale-[0.98]" disabled={!ids.length} onClick={() => apply({ allInRobot: true })}>
              In Robot
            </button>
            <button className="btn active:scale-[0.98]" disabled={!done.some((p) => isInRobot(p) || (p.inRobot ?? 0) > 0)} onClick={() => apply({ inRobot: 0 })}>
              Out of robot
            </button>
          </>
        )}
        {mode === "spare" && (
          <>
            <label className="flex items-center gap-2 text-sm whitespace-nowrap">
              Spares each
              <input value={spares} onChange={(e) => setSpares(e.target.value)} inputMode="numeric" className="input w-20 tabular-nums" aria-label="Spares each" />
            </label>
            <button className="btn-primary active:scale-[0.98]" disabled={!ids.length || !sparesOk} onClick={() => apply({ spareQty: n })}>
              Need spare
            </button>
            <button className="btn active:scale-[0.98]" disabled={!selected.some((p) => p.spareQty > 0)} onClick={() => apply({ spareQty: 0 })}>
              No spares
            </button>
          </>
        )}
        <button className="btn active:scale-[0.98]" onClick={onSelectAll}>
          Select all ({total})
        </button>
        <button className="btn ml-auto active:scale-[0.98]" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
