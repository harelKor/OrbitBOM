"use client";

import { useEffect } from "react";

// The people waiting on an admin (join and project requests), from the open Members page to the
// count beside its link in the left panel: an approval there counts at once.
export const WAITING_EVENT = "orbit-members-waiting";

export function WaitingCount({ n }: { n: number }) {
  useEffect(() => {
    window.dispatchEvent(new CustomEvent<number>(WAITING_EVENT, { detail: n }));
  }, [n]);
  return null;
}
