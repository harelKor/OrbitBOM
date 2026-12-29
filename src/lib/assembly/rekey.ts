// Onshape can give a part another id while Update BOM keeps it as the same part (lib/sync/merge.ts).
// Steps and sub-assemblies hold parts by their Onshape key, so they are moved to the new one. Pure;
// the saving is rekeySteps.ts.
import { copyItem, itemCopy, itemKey } from "./copies";
import type { StepGuide } from "./guide";

// Each old key's new one. `rows`: a system's parts that stay in its BOM, with their key before and
// after. Parts can share a key (every length of a standard screw does): it moves only when all of
// them go to the same new one, as a step can't say which of them it meant.
export function movedKeys(rows: readonly { was: string | null; now: string | null }[]): Map<string, string> {
  const to = new Map<string, Set<string | null>>();
  for (const { was, now } of rows) if (was) to.set(was, (to.get(was) ?? new Set()).add(now));
  return new Map([...to].flatMap(([was, all]) => {
    const [now] = all;
    return all.size === 1 && now && now !== was ? [[was, now] as const] : [];
  }));
}

// All keys at once, never one after the other: two parts can swap their ids. A copy keeps its own id.
export function rekeyItem(item: string, moved: ReadonlyMap<string, string>): string {
  const to = moved.get(itemKey(item));
  const copy = itemCopy(item);
  return !to ? item : copy ? copyItem(to, copy) : to;
}
type Rekey = (item: string) => string;
const all = (items: readonly string[], to: Rekey) => [...new Set(items.map(to))];
export const rekeyItems = (items: readonly string[], moved: ReadonlyMap<string, string>) => all(items, (i) => rekeyItem(i, moved));

export function rekeyGuide(g: StepGuide, moved: ReadonlyMap<string, string> | Rekey): StepGuide {
  const to: Rekey = typeof moved === "function" ? moved : (i) => rekeyItem(i, moved);
  return {
    ...g,
    shots: g.shots.map((s) => ({
      ...s,
      clear: all(s.clear, to),
      hidden: all(s.hidden, to),
      moves: s.moves.map((m) => ({ ...m, items: all(m.items, to) })),
      labels: s.labels.map((l) => ({ ...l, item: to(l.item) })),
    })),
    flip: g.flip && { ...g.flip, item: to(g.flip.item) },
  };
}
