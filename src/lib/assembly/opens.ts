// "What opens more steps" (Harel, 2026-12-31): what to do so more steps can be built, the quickest first:
// parts that wait only for their last QA, what arrived and isn't put away, an order on its way, a part being
// made. It works out sets (two parts at QA for one step), and a step counts only when the steps it needs (the
// ones before it in its column, when nobody said) are built or can be by then. Pure, over ready.ts; shown by components/assembly/OpensList.tsx.
import { pileKey, type Readiness, type Stocked, type Unit } from "./ready";
import { ROBOT, type Place } from "./groups";
import type { Coming } from "./stock";
import { standsFor, type Book } from "./view";

export type OpensPart = { part: Stocked; copies: number }; // copies: how many come with it
export type Opens = {
  key: string;
  // "here": several things at once, or parts being made.
  how: "qa" | "arrived" | "order" | "here";
  steps: number; // steps that can be built after it and couldn't before; none is counted in two of them
  parts: OpensPart[];
  vendor: string | null; // an order's
  due: string | null;
};

// More things than this for one step isn't something to do tonight.
const MOST_AT_ONCE = 3;

const HOW: Coming["how"][] = ["qa", "arrived", "order", "made"];
// Among the parts being made: out of post processing first, a factory's last.
const rankOf = (p: Stocked) => {
  const { coming, where } = p.stock;
  const made = coming?.how === "made" ? (where.kind === "post" ? 0 : where.kind === "machine" && where.factory ? 2 : 1) : 0;
  return HOW.indexOf(coming!.how) + made;
};
const gain = (p: Stocked) => (p.stock.coming ? Math.max(0, p.stock.coming.copies - p.stock.have) : 0);
// What has to happen, once for all the parts it brings: one order is one thing.
const thingOf = (p: Stocked) => {
  const { how, order } = p.stock.coming!;
  return how === "arrived" ? "arrived" : how === "order" && order ? `order:${order}` : p.id;
};

export function whatOpens(book: Book, ready: Pick<Readiness, "units" | "unitsOf">): Opens[] {
  const { asked, piles } = shortfalls(ready.units);

  // Per pile, how many copies have to come before these units have theirs; null: a part of them left CAD.
  type Want = Map<string, number>;
  const wantOf = (units: Unit[]): Want | null => {
    const want: Want = new Map();
    for (const u of units) {
      if (u.ticked) continue;
      if (u.gone) return null;
      for (const [pile, n] of asked.get(u) ?? []) want.set(pile, Math.max(want.get(pile) ?? 0, n));
    }
    return want;
  };
  const join = (a: Want, b: Want): Want => {
    const out = new Map(a);
    for (const [pile, n] of b) out.set(pile, Math.max(out.get(pile) ?? 0, n));
    return out;
  };
  // The parts that bring that many, the quickest ones; null when what's on its way isn't enough.
  const partsFor = (want: Want): Stocked[] | null => {
    const out: Stocked[] = [];
    for (const [pile, n] of want) {
      let sum = 0;
      const got: Stocked[] = [];
      for (const p of piles.get(pile) ?? []) {
        if (sum >= n) break;
        got.push(p);
        sum += gain(p);
      }
      if (sum < n) return null;
      for (const p of got) {
        if (sum - gain(p) >= n) sum -= gain(p); // the others bring enough without it
        else out.push(p);
      }
    }
    return out;
  };

  // Every step that opens, with the parts it needs for it.
  const found: { at: number; parts: Stocked[] }[] = [];
  const places: Place[] = [ROBOT, ...book.systems.flatMap((s) => [{ systemId: s.id, sub: null }, ...s.subs.map((x) => ({ systemId: s.id, sub: x.code }))])];
  for (const place of places) {
    let before: Want | null = new Map(); // what the steps so far in this column wait for
    const upToOf = new Map<string, Want | null>(); // and each step with all it needs
    for (const s of book.steps(place)) {
      if (book.done(s)) continue;
      const inner = standsFor(s);
      const own = wantOf(ready.unitsOf(s));
      const needed: Want | null = s.needs ? s.needs.reduce<Want | null>((a, id) => (a && upToOf.has(id) ? (upToOf.get(id) ? join(a, upToOf.get(id)!) : null) : a), new Map()) : before;
      const upTo: Want | null = own && needed && join(needed, own);
      upToOf.set(s.id, upTo);
      // A sub-assembly or a system is built on its own bench; one with steps inside is counted by those.
      const want = inner ? (book.steps(inner).length ? null : own) : upTo;
      const parts = want?.size ? partsFor(want) : null;
      if (parts) found.push({ at: found.length, parts });
      before = own && before && join(before, own);
    }
  }

  // Everything QA can open is one line: it can all be done in one go.
  const groups = new Map<string, { things: string[]; steps: typeof found }>();
  for (const f of found) {
    const things = [...new Set(f.parts.filter((p) => p.stock.coming!.how !== "qa").map(thingOf))].sort();
    if (things.length > MOST_AT_ONCE) continue;
    const key = things.join("|") || "qa";
    const g = groups.get(key) ?? { things, steps: [] };
    g.steps.push(f);
    groups.set(key, g);
  }
  // What opens a step alone is said alone; with something more it's for after that.
  const all = [...groups].filter(([, g]) => !g.things.length || ![...groups.values()].some((o) => o !== g && o.things.length > 0 && o.things.length < g.things.length && o.things.every((t) => g.things.includes(t))));

  const partsIn = (steps: typeof found) => [...new Set([...steps].sort((a, b) => a.parts.length - b.parts.length || a.at - b.at).flatMap((f) => f.parts))];
  const atQa = new Set(partsIn(groups.get("qa")?.steps ?? []));
  return all
    .map(([key, g]) => {
      const parts = partsIn(g.steps).filter((p) => key === "qa" || !atQa.has(p)); // said in the line above it
      const how = parts[0].stock.coming!.how;
      // One order, or what arrived, and nothing beside it.
      const one = g.things.length < 2 && how !== "made" && parts.every((p) => p.stock.coming!.how === how);
      const order = one && how === "order" ? parts[0].stock : null;
      const opens: Opens = {
        key,
        how: one ? how : "here",
        steps: g.steps.length,
        parts: parts.map((part) => ({ part, copies: gain(part) })),
        vendor: order?.coming!.vendor ?? null,
        due: order?.due ?? null,
      };
      return { opens, rank: Math.max(...parts.map(rankOf)), things: g.things.length, first: Math.min(...g.steps.map((f) => f.at)) };
    })
    .sort((a, b) => a.rank - b.rank || a.things - b.things || b.opens.steps - a.opens.steps || a.first - b.first)
    .map((x) => x.opens);
}

// The first `most` parts of the list, for a folded one.
export function firstParts(list: readonly Opens[], most: number): Opens[] {
  const before = (i: number) => list.slice(0, i).reduce((n, o) => n + o.parts.length, 0);
  return list.map((o, i) => ({ ...o, parts: o.parts.slice(0, Math.max(0, most - before(i))) })).filter((o) => o.parts.length);
}

// New copies go where hand() (ready.ts) would put them: first what built steps still miss, then the units in
// build order. So a unit has its own once as many came as everyone up to it misses.
function shortfalls(units: readonly Unit[]) {
  const missed = new Map<string, number>(); // per pile, so far
  const asked = new Map<Unit, Map<string, number>>();
  const piles = new Map<string, Stocked[]>();
  for (const ticked of [true, false])
    for (const u of units) {
      if (u.ticked !== ticked) continue;
      const own = new Map<string, number>();
      for (const n of u.needs) {
        const pile = pileKey(n.part);
        const list = piles.get(pile) ?? [];
        if (!list.includes(n.part)) piles.set(pile, [...list, n.part]);
        const short = n.copies - n.here;
        if (short <= 0) continue;
        missed.set(pile, (missed.get(pile) ?? 0) + short);
        own.set(pile, missed.get(pile)!);
      }
      if (own.size) asked.set(u, own);
    }
  for (const [pile, list] of piles) piles.set(pile, list.filter((p) => gain(p) > 0).sort((a, b) => rankOf(a) - rankOf(b)));
  return { asked, piles };
}
