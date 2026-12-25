"use client";

import { useOptimistic, useTransition } from "react";
import { usePartSave } from "@/components/bom/usePartSave";
import { useSavedAhead } from "@/components/bom/useSavedAhead";
import { toast } from "@/components/ui/Toaster";
import { neededInRobot } from "@/lib/assembly/inRobot";
import type { Need } from "@/lib/assembly/ready";
import type { AssemblyPart } from "@/lib/data/assembly";

// Counting parts into the robot on the Assembly page (Harel, 2026-12-25; it was the Assembly parts
// page): one button on a step's part, − / + in the place's Parts window.

const sum = (now: number, n: number) => now + n;

// A step's part: "In robot" puts in the copies this step takes that are here; a purple ✓ once they
// all are. Taking copies out is in the part's window and the Parts window, where the whole count shows.
export function StepRobotButton({ needs, canWork }: { needs: Need[]; canWork: boolean }) {
  const inNow = needs.every((n) => n.inRobot >= n.copies);
  const [saved, ahead] = useSavedAhead(inNow, needs, (_: boolean, v: boolean) => v);
  const [shown, show] = useOptimistic(saved);
  const [pending, start] = useTransition();
  const savePart = usePartSave();
  if (!needs.length) return null;
  if (shown)
    return (
      <span className="shrink-0 rounded-full bg-purple-500/15 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-purple-600" title="In the robot">
        ✓ <span>In Robot</span>
      </span>
    );
  const loose = needs.filter((n) => n.part.stock.inStock && n.here > n.inRobot);
  if (!canWork || !loose.length) return null;
  const all = needs.every((n) => n.inRobot >= n.copies || (n.part.stock.inStock && n.here >= n.copies));
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          if (all) show(true);
          for (const n of loose) {
            const r = await savePart([n.part.id], { add: { inRobot: n.here - n.inRobot } }, all ? ahead(true) : () => () => {});
            if (r.error) toast(`Couldn't save: ${r.error}`, true);
          }
        })
      }
      className="btn h-7 shrink-0 px-2 text-xs active:scale-[0.98] pointer-coarse:h-9"
    >
      In Robot
    </button>
  );
}

// A part's whole count: − 2/4 + and All.
export function RobotCount({ part, canWork }: { part: AssemblyPart; canWork: boolean }) {
  const [saved, ahead] = useSavedAhead(part.stock?.inRobot ?? 0, part, sum);
  const [count, add] = useOptimistic(saved, sum);
  const [, start] = useTransition();
  const savePart = usePartSave();
  const needed = neededInRobot({ quantity: part.qty });
  const all = count >= needed;
  const move = (n: number) =>
    start(async () => {
      add(n);
      const r = await savePart([part.id], { add: { inRobot: n } }, ahead(n));
      if (r.error) toast(`Couldn't save: ${r.error}`, true);
    });
  const btn = "btn h-8 w-8 justify-center px-0 text-base font-bold active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9";
  const number = <span className={`w-11 text-center font-mono text-sm font-semibold tabular-nums ${all ? "text-purple-600" : ""}`}>{`${count}/${needed}`}</span>;
  if (!canWork) return number;
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      {!all && needed > 1 && (
        <button type="button" className="btn h-8 px-2 text-xs active:scale-[0.98] pointer-coarse:h-9" onClick={() => move(needed - count)}>
          All
        </button>
      )}
      <button type="button" className={btn} disabled={count === 0} onClick={() => move(-1)} aria-label={`One less ${part.name} in the robot`}>
        −
      </button>
      {number}
      <button type="button" className={btn} disabled={all} onClick={() => move(1)} aria-label={`One more ${part.name} in the robot`}>
        +
      </button>
    </span>
  );
}
