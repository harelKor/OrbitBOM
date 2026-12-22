// How well found groups match the team's: the adjusted Rand index (1 = the same split, 0 = no
// better than chance) and the share of parts in the found group that best stands for their own
// (each found group standing for one of the team's at most).
export function score(found: Map<string, string>, truth: (p: string) => string | undefined) {
  const parts = [...found.keys()].filter((p) => truth(p));
  const pairs = (n: number) => (n * (n - 1)) / 2;
  const count = (key: (p: string) => string) => {
    const m = new Map<string, number>();
    for (const p of parts) m.set(key(p), (m.get(key(p)) ?? 0) + 1);
    return m;
  };
  const both = count((p) => `${found.get(p)}|${truth(p)}`);
  const sum = (m: Map<string, number>) => [...m.values()].reduce((s, n) => s + pairs(n), 0);
  const [ij, a, b] = [sum(both), sum(count((p) => found.get(p)!)), sum(count((p) => truth(p)!))];
  const expected = (a * b) / pairs(parts.length);
  const used = new Set<string>();
  const usedTruth = new Set<string>();
  let right = 0;
  for (const [k, n] of [...both].sort((x, y) => y[1] - x[1])) {
    const [f, t] = k.split("|");
    if (used.has(f) || usedTruth.has(t)) continue;
    used.add(f);
    usedTruth.add(t);
    right += n;
  }
  return { ari: (ij - expected) / ((a + b) / 2 - expected), placed: right / parts.length };
}
