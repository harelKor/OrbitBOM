// What each step of a column waits for (plan/assembly-build-map.md, Harel 2027-01-01), worked out from the
// finished 3D: a step needs the steps whose parts its own go on, and the ones whose way in it would close.
// Everything else can be built beside it. Pure; scripts/cad/needs.ts reads the 3D for it, Claude and CAD correct it.

export type NeedStep = {
  id: string;
  bench: boolean; // a sub-assembly's step: built on its own bench, it waits for nothing here
  copies: readonly number[]; // the copies it adds, none for "Square the frame"
  job: string | null;
};

// `touching`: copies that touch. `closes`: [a, b] when what step b adds stands in the way of step a's parts
// (both by their place in the list). Returns each step's needs, without those another of its needs brings along.
export function stepNeeds(steps: readonly NeedStep[], touching: Iterable<readonly [number, number]>, closes: readonly (readonly [number, number])[] = []): Map<string, string[]> {
  const owner = new Map<number, number>();
  steps.forEach((s, i) => s.copies.forEach((c) => !owner.has(c) && owner.set(c, i)));
  const needs = steps.map(() => new Set<number>());
  const add = (a: number, b: number) => a < b && !steps[b].bench && needs[b].add(a);
  for (const [x, y] of touching) {
    const [a, b] = [owner.get(x), owner.get(y)];
    if (a !== undefined && b !== undefined) add(Math.min(a, b), Math.max(a, b));
  }
  for (const [a, b] of closes) add(a, b);

  // Every step behind each one, in the list's order, so a step's own are known before it.
  const behind: Set<number>[] = [];
  steps.forEach((s, i) => {
    // Work with no parts of its own (square it, tighten it) is on what its job built so far; without a job,
    // on the step before it.
    if (!s.copies.length && !s.bench) {
      const same = steps.flatMap((x, j) => (j < i && s.job !== null && x.job === s.job ? [j] : []));
      for (const j of same.length ? same : i ? [i - 1] : []) needs[i].add(j);
    }
    const all = () => new Set([...needs[i]].flatMap((n) => [n, ...behind[n]]));
    // Whatever goes on that afterwards waits for it too.
    for (let j = 0; j < i; j++) {
      const on = steps[j];
      if (on.copies.length || on.bench || s.bench || needs[i].has(j)) continue;
      const mine = all();
      if (!mine.has(j) && [...needs[j]].some((n) => mine.has(n))) needs[i].add(j);
    }
    behind.push(all());
  });
  return new Map(steps.map((s, i) => [s.id, [...needs[i]].filter((n) => ![...needs[i]].some((o) => o !== n && behind[o].has(n))).sort((a, b) => a - b).map((n) => steps[n].id)]));
}
