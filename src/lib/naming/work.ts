// Whether a system's Naming has something to do (Harel, 2026-12-31: the tool stands out on the page only
// then): made parts with no code of this system yet, and codes out of order (a number that doesn't follow
// on from its place, or two parts with one code). Pure: the page counts it as it draws.
import { baseOf, draftFromCodes, guessSystemNumber, parseCode, parsePrototypeCode, placeDraft, prototypeDraftFromCodes, prototypeToken, systemDigit } from "./code";

export type Named = { id: string; name: string | null };
export type NamingWork = { unnamed: number; outOfOrder: number };

export function namingWork(parts: Named[], systemName: string, prototype = false): NamingWork {
  if (!parts.length) return { unnamed: 0, outOfOrder: 0 };
  const byId = new Map(parts.map((p) => [p.id, p.name]));
  if (prototype) {
    const token = prototypeToken(systemName);
    const codeOf = (name: string | null) => {
      const c = parsePrototypeCode(name);
      return c && c.token === token ? c : null;
    };
    const unnamed = parts.filter((p) => !codeOf(p.name)).length;
    const placed = placeDraft(prototypeDraftFromCodes(parts, token)).map((p) => ({ ...p, has: codeOf(byId.get(p.partId) ?? null)!.n }));
    const times = new Map<number, number>();
    for (const p of placed) times.set(p.has, (times.get(p.has) ?? 0) + 1);
    const outOfOrder = placed.filter((p) => p.has !== p.n || times.get(p.has)! > 1).length;
    return { unnamed, outOfOrder };
  }
  const system = systemDigit(systemName) ?? guessSystemNumber(parts.map((p) => p.name));
  if (system === null) return { unnamed: parts.length, outOfOrder: 0 };
  const codeOf = (name: string | null) => {
    const c = parseCode(name);
    return c && c.system === system ? c : null;
  };
  const unnamed = parts.filter((p) => !codeOf(p.name)).length;
  const placed = placeDraft(draftFromCodes(parts, system));
  const bases = new Map<string, number>();
  for (const p of placed) {
    const base = baseOf(codeOf(byId.get(p.partId) ?? null)!);
    bases.set(base, (bases.get(base) ?? 0) + 1);
  }
  const outOfOrder = placed.filter((p) => {
    const c = codeOf(byId.get(p.partId) ?? null)!;
    return c.n !== p.n || bases.get(baseOf(c))! > 1;
  }).length;
  return { unnamed, outOfOrder };
}
