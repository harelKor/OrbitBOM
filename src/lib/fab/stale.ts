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

// A batch's file is also older than its parts when they aren't the ones it was made for: a part that
// joined the batch after it (or left it), or one whose newest QA, after the file, sent pieces back to
// be made again (the file cuts every piece of every part). `kept`: the batch's parts when the file came
// in, null for a file from before they were kept.
export function batchChangedSince(since: Date, now: readonly string[], kept: readonly string[] | null, sentBackAt: ReadonlyMap<string, Date>): string[] {
  const was = kept && new Set(kept);
  const is = new Set(now);
  const joined = was ? now.filter((id) => !was.has(id)) : [];
  const left = kept ? kept.filter((id) => !is.has(id)) : [];
  const back = now.filter((id) => (sentBackAt.get(id)?.getTime() ?? 0) > since.getTime());
  return [...new Set([...joined, ...left, ...back])];
}
