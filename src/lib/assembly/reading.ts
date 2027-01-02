// Reading a job by scrolling with one 3D that stays (plan/assembly-build-map.md, Harel 2027-01-01): the
// sentence on the reading line is the one the 3D shows. The line lies a little under the top of what is
// read; on the page's first and last screen it glides, so the first sentence is read before any scrolling and
// the last one at its end. Pure, in px of the page; the browser side is components/assembly/Reader.tsx.

export type Page = {
  tops: readonly number[]; // where each sentence begins
  line: number; // how far under the top of the screen the reading line lies
  most: number; // the furthest the page scrolls
};

const QUICK = 2; // how much faster than the scroll the line glides at the two ends

function lineAt({ tops, line, most }: Page, scroll: number): number {
  const first = tops[0];
  const top = Math.min(line, first + QUICK * scroll);
  const last = tops[tops.length - 1] - most; // where the last one stands once the page is at its end
  if (most <= 0) return top;
  // Never so quick that a short page starts past its first sentence, never so slow that it ends before its last.
  const speed = Math.max(QUICK, (last - first) / most);
  return Math.max(top, last - speed * (most - scroll));
}

// Which sentence is read at this scroll; -1 with none.
export function readAt(page: Page, scroll: number): number {
  if (!page.tops.length) return -1;
  const y = scroll + lineAt(page, scroll) + 1;
  let at = 0;
  for (let i = 1; i < page.tops.length && page.tops[i] <= y; i++) at = i;
  return at;
}

// Where to scroll so that sentence is the one read.
export function scrollFor(page: Page, i: number): number {
  const want = page.tops[i] + 8;
  let [lo, hi] = [0, Math.max(0, page.most)];
  if (i === 0) return Math.min(hi, Math.max(0, page.tops[0] - page.line + 8));
  for (let k = 0; k < 24; k++) {
    const mid = (lo + hi) / 2;
    if (mid + lineAt(page, mid) < want) lo = mid;
    else hi = mid;
  }
  return Math.round(hi);
}
