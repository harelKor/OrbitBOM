// Whether something made from a released part (a batch's G-code, its Onshape layout) at `since` is of
// an older state than the shop makes now: the part's shape or amount moved after it. A part released
// again unchanged isn't newer. Pure.
export type LockState = { rowId: string | null; sig: string | null; quantity: number | null };
export function movedSince(now: (LockState & { at: string }) | null, releases: (LockState & { at: Date })[], since: Date): boolean {
  if (!now || new Date(now.at) <= since) return false;
  const was = releases.filter((r) => r.at <= since).sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  if (!was) return true; // first released after it
  if (was.sig && now.sig) return was.sig !== now.sig || (was.quantity !== null && now.quantity !== null && was.quantity !== now.quantity);
  return was.rowId !== now.rowId;
}
