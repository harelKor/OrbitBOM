// Which part of the BOM each copy of a screw is. Every length of an Onshape standard screw has the same
// part key (the lengths are configurations of one Part Studio), so the key alone can't say; each
// length has a mesh file of its own, and the size of its shape tells which one it is. Pure.
import { copyItem, itemKey } from "./copies";
import { screwSize } from "./fastenerSize";

type Row = { key: string; id: string; systemId: string; name: string };
type Placed = { s: number; k: string; o?: string; g?: number };

// A screw's length without its head, about, from its shape's sides in mm: the head is as wide as it is
// deep, so the side unlike the other two runs along the screw.
export function screwLength(sides: readonly number[], d: number, head: string | null): number {
  const [a, b, c] = [...sides].sort((x, y) => x - y);
  const along = c - b < b - a ? a : c;
  return along - (/button/i.test(head ?? "") ? d * 0.55 : d);
}

// The parts of each system that share a key with another part of it.
export function sharedKeys<T extends Row>(parts: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const p of parts) out.set(`${p.systemId}|${p.key}`, [...(out.get(`${p.systemId}|${p.key}`) ?? []), p]);
  for (const [k, rows] of out) if (rows.length < 2) out.delete(k);
  return out;
}

// "<key>#<copy>" → part id, for the copies of shared keys whose length says which part they are. The rest
// are left out. `sides`: a part's size in mm in the mesh file numbered `s`.
export function copyParts(shared: ReadonlyMap<string, readonly Row[]>, placements: readonly Placed[], groups: readonly { systemIds: readonly string[] }[], sides: (s: number, key: string) => readonly number[] | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of placements) {
    if (!p.o) continue;
    const rows = (groups[p.g ?? 0]?.systemIds ?? []).flatMap((id) => shared.get(`${id}|${p.k}`) ?? []);
    const size = rows.length ? sides(p.s, p.k) : null;
    if (!size) continue;
    const near = rows
      .flatMap((r) => {
        const x = screwSize(r.name);
        return x ? [{ id: r.id, off: Math.abs(screwLength(size, x.d, x.head) - x.length) }] : [];
      })
      .sort((a, b) => a.off - b.off);
    if (near[0]?.off < 0.9 && !(near[1] && near[1].off - near[0].off < 0.4)) out[copyItem(p.k, p.o)] = near[0].id;
  }
  return out;
}

type Known<T extends Row> = { parts: readonly T[]; copyPart?: Record<string, string> };

// The part an item is a copy of; one of a shared key that wasn't told apart is the key's last part, as before.
export function partFinder<T extends Row>({ parts, copyPart }: Known<T>): (item: string) => T | undefined {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const byKey = new Map(parts.map((p) => [p.key, p]));
  return (item) => byId.get(copyPart?.[item] ?? "") ?? byKey.get(itemKey(item));
}

// Items by part, in first-seen order: `copies` null for the whole part, else how many single copies.
export function rowsOf<T extends Row>(data: Known<T>, items: Iterable<string>, systemId: string | null = null): { part: T; copies: number | null }[] {
  const find = partFinder(data);
  const out = new Map<string, { part: T; copies: number | null }>();
  for (const item of items) {
    const whole = !item.includes("#");
    // The whole key of a shared one is every length of it.
    const shared = whole && systemId ? data.parts.filter((p) => p.systemId === systemId && p.key === item) : [];
    const one = find(item);
    for (const part of shared.length ? shared : one ? [one] : []) {
      const e = out.get(part.id) ?? { part, copies: 0 };
      if (whole) e.copies = null;
      else if (e.copies !== null) e.copies++;
      out.set(part.id, e);
    }
  }
  return [...out.values()];
}
