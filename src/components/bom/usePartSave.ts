"use client";

import { useRouter } from "next/navigation";
import { startTransition, useCallback } from "react";
import { updatePart, updateParts, type ActionResult } from "@/app/(app)/parts-actions";
import { isCounterOnly, type PartChanges } from "@/lib/parts/changes";
import { toast } from "@/components/ui/Toaster";
import { safeAction } from "@/lib/safeAction";

// Every page's part save (one part or many), for use inside the page's startTransition after its
// addOptimistic. A − / + tap (isCounterOnly) saves without re-rendering the page (audit
// 2026-11-25 PERF-7: each tap used to send the robot's pages back to the phone) and refreshes it
// once, BURST_MS after the last tap of a burst answered. Its promise ends with that refresh, so the
// page's optimistic counts stay on screen until the fresh page replaces them (React keeps optimistic
// state while any action is pending). Any other save re-renders as before.
const BURST_MS = 700;

let timer: ReturnType<typeof setTimeout> | undefined;
let waiting: (() => void)[] = [];
let refresh: (() => void) | null = null;

// Waits for the burst to end, then refreshes the page once for every save that waited.
function refreshAfterBurst(): Promise<void> {
  return new Promise((done) => {
    waiting.push(done);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const all = waiting;
      waiting = [];
      // In a transition, so the old page (with the counts as tapped) stays up until the new one is ready.
      startTransition(() => refresh?.());
      for (const d of all) d();
    }, BURST_MS);
  });
}

// What the save did besides (a material that had run out was ordered), for a moment at the bottom.
function told(r: ActionResult): ActionResult {
  if (!r.error && r.message) toast(r.message);
  return r;
}

export function usePartSave() {
  const router = useRouter();
  return useCallback(
    async (ids: string[], changes: PartChanges): Promise<ActionResult> => {
      if (ids.length !== 1) return told(await safeAction(() => updateParts(ids, changes)));
      const quiet = isCounterOnly(changes);
      const r = await safeAction(() => updatePart(ids[0], changes, quiet ? { quiet } : undefined));
      if (quiet && !r.error) {
        refresh = router.refresh;
        await refreshAfterBurst();
      }
      return told(r);
    },
    [router],
  );
}
