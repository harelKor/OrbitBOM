// What arrived of one order line, spread over its parts (the same part in several systems): each
// gets up to what it ordered, in order, and anything over goes to the last one.
export function shareOut(got: number, amounts: number[]): number[] {
  let left = Math.max(0, Math.round(got));
  const out = amounts.map((a) => {
    const n = Math.min(left, Math.max(0, a));
    left -= n;
    return n;
  });
  if (left && out.length) out[out.length - 1] += left;
  return out;
}
