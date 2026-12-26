"use client";

import { useOptimistic, useTransition } from "react";
import { usePartSave } from "@/components/bom/usePartSave";
import { useSavedAhead } from "@/components/bom/useSavedAhead";
import { toast } from "@/components/ui/Toaster";
import type { Need } from "@/lib/assembly/ready";

// Counting parts into the robot from the Parts list: "In Robot" puts in the copies this step takes that are here; a purple ✓ once they
// all are. Taking copies out is in the part's window.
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
