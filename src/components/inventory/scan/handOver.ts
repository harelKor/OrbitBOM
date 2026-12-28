import type { Draft } from "../ItemForm";

// Something new found by the Scan beside the search, on its way to Inventory's add window: taken at once by
// the Inventory page on screen, or by the one that opens next.
let waiting: Partial<Draft> | null = null;
let taker: ((d: Partial<Draft>) => void) | null = null;
// True: a page took it, nothing to open.
export function handOver(draft: Partial<Draft>): boolean {
  if (taker) taker(draft);
  else waiting = draft;
  return !!taker;
}
export function takeOver(take: (d: Partial<Draft>) => void): () => void {
  taker = take;
  if (waiting) take(waiting);
  waiting = null;
  return () => {
    if (taker === take) taker = null;
  };
}
