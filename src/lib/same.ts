const plain = (v: unknown): v is Record<string, unknown> => {
  if (typeof v !== "object" || v === null) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};
const idOf = (v: unknown) => (plain(v) && typeof v.id === "string" ? v.id : undefined);

// `next`, with every part of it that equals `prev` handed back as the very object `prev` had (and
// `prev` itself when nothing differs). Every save sends a page's whole data again as new objects;
// with this only what really changed looks new, so React skips the cards that stayed the same.
// Items with an id are matched by it, so a re-sorted list still keeps its rows. Neither input is changed.
export function keepSame<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next;
  if (Array.isArray(prev) && Array.isArray(next)) {
    let byId: Map<string, unknown> | null = null;
    let same = prev.length === next.length;
    const out = next.map((v, i) => {
      const id = idOf(v);
      let old: unknown = prev[i];
      if (id !== undefined && idOf(old) !== id) {
        byId ??= new Map(prev.map((p) => [idOf(p) ?? "", p]));
        old = byId.get(id);
      }
      const kept = keepSame(old, v);
      if (!Object.is(kept, prev[i])) same = false;
      return kept;
    });
    return (same ? prev : out) as T;
  }
  if (prev instanceof Date && next instanceof Date) return prev.getTime() === next.getTime() ? (prev as T) : next;
  if (plain(prev) && plain(next)) {
    const keys = Object.keys(next);
    let same = Object.keys(prev).length === keys.length;
    const out: Record<string, unknown> = {};
    for (const k of keys) {
      out[k] = keepSame(prev[k], (next as Record<string, unknown>)[k]);
      if (!Object.is(out[k], prev[k]) || !(k in prev)) same = false;
    }
    return (same ? prev : out) as T;
  }
  return next;
}
