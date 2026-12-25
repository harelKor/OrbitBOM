"use client";

import { useRouter } from "next/navigation";
import { startTransition, useCallback } from "react";
import { updatePart, updateParts, type ActionResult } from "@/app/(app)/parts-actions";
import { isCounterOnly, type PartChanges } from "@/lib/parts/changes";
import { toast } from "@/components/ui/Toaster";
import { serverAnswers, setConnection, trackSave } from "@/lib/connection";
import { pageRefresher } from "@/lib/pageRefresh";
import { safeAction } from "@/lib/safeAction";

// Every page's part save (one part or many), for use inside the page's startTransition after its
// addOptimistic. A − / + tap (isCounterOnly) saves without re-rendering the page (audit
// 2026-11-25 PERF-7: each tap used to send the robot's pages back to the phone) and refreshes it
// once, after the last tap of a burst answered. Its promise ends with that refresh, so the
// page's optimistic counts stay on screen until the fresh page replaces them (React keeps optimistic
// state while any action is pending). Any other save re-renders as before.
// When the server stops answering after a tap was saved, the page isn't refreshed: `ahead`
// (useSavedAhead) keeps the count on screen until it can be.
const refresher = pageRefresher({ answers: serverAnswers, behind: (behind) => setConnection({ behind }) });
if (typeof window !== "undefined") window.addEventListener("online", refresher.again);

// What the save did besides (a material that had run out was ordered), for a moment at the bottom.
function told(r: ActionResult): ActionResult {
  if (!r.error && r.message) toast(r.message);
  return r;
}

export function usePartSave() {
  const router = useRouter();
  return useCallback(
    async (ids: string[], changes: PartChanges, ahead: () => () => void): Promise<ActionResult> => {
      // In a transition, so the old page (with the counts as tapped) stays up until the new one is ready.
      const refresh = () => startTransition(() => router.refresh());
      const quiet = ids.length === 1 && isCounterOnly(changes);
      const r = await trackSave(safeAction(() => (ids.length === 1 ? updatePart(ids[0], changes, quiet ? { quiet } : undefined) : updateParts(ids, changes))));
      if (r.dropped) {
        // It may have been saved with only the answer lost: a second tap would count it twice.
        refresher.whenUp(refresh);
        return { ...r, error: "The connection dropped, so this may not be saved. Check it before you try again." };
      }
      if (quiet && !r.error) {
        const hold = ahead();
        // In a transition too: it takes over from the optimistic count in the same draw.
        await refresher.afterBurst(refresh, () => startTransition(hold));
      }
      return told(r);
    },
    [router],
  );
}
