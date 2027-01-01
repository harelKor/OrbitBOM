// Which parts are the same part under another Onshape id (Harel, 2027-01-01): taking a newer version of a Derive gives
// every part it holds a new one, and without this an update listed the whole plate tab as removed and added. Update BOM
// finds them by name (sync/merge.ts); here the same for two states of a 3D model. Pure.

// A part's tab (document and element) of its key "did:eid:partId".
const tabOf = (k: string) => k.slice(0, k.lastIndexOf(":"));

// Each old key's new one: in the same tab, under the same name, gone on one side and new on the other, and the only such
// part on both. Two alike that changed ids can't be told apart, so they stay removed and added.
export function newIds(old: { keys: Iterable<string>; names: Record<string, string> }, now: { keys: Iterable<string>; names: Record<string, string> }): Map<string, string> {
  const [was, is] = [new Set(old.keys), new Set(now.keys)];
  const only = (mine: Set<string>, other: Set<string>, names: Record<string, string>) => {
    const out = new Map<string, string[]>();
    for (const k of mine) {
      const name = names[k]?.trim();
      if (!name || other.has(k)) continue;
      const id = `${tabOf(k)}|${name}`;
      out.set(id, [...(out.get(id) ?? []), k]);
    }
    return out;
  };
  const fresh = only(is, was, now.names);
  return new Map(
    [...only(was, is, old.names)].flatMap(([id, gone]) => {
      const came = fresh.get(id);
      return gone.length === 1 && came?.length === 1 ? [[gone[0], came[0]] as const] : [];
    }),
  );
}

// An older plan with its parts under the ids they have now; `was`: the id its files and mass properties hold it under.
type Plan = { placements: { k: string; was?: string }[]; names: Record<string, string> };
export function followIds<P extends Plan>(old: P, now: Plan): { old: P; ids: Map<string, string> } {
  const ids = newIds({ keys: old.placements.map((p) => p.k), names: old.names }, { keys: now.placements.map((p) => p.k), names: now.names });
  if (!ids.size) return { old, ids };
  const names = { ...old.names };
  for (const [was, is] of ids) names[is] = old.names[was];
  return { old: { ...old, placements: old.placements.map((p) => (ids.has(p.k) ? { ...p, k: ids.get(p.k)!, was: p.k } : p)), names }, ids };
}
