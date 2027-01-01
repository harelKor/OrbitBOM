// What's missing to start (plan/missing-to-start.md, Harel 2026-12-24): which assembly steps can be
// built now, and what the others wait for. Pure, over the page's book and each
// part's stock (stock.ts), so the page works it out again on every tick.
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";
import { itemCopy, itemKey } from "./copies";
import { placeKey, ROBOT, type Place } from "./groups";
import type { PartStock, Where } from "./stock";
import { standsFor, type Book } from "./view";

export type Stocked = AssemblyPart & { stock: PartStock };

// What one step (or a place's parts no step holds) needs of one part.
export type Need = {
  part: Stocked;
  copies: number;
  here: number; // of those, the ones it gets
  inRobot: number; // of the ones it gets, already in the robot
  short: number;
  where: Where; // where the short ones are
  due: string | null;
  kept: { copies: number; step: AssemblyStep } | null; // copies that are here but an earlier step gets
  more: number; // a ticked step's: copies CAD added since it was built, not in the robot yet
};

// A unit takes parts: a plain step, a sub-assembly or system step with no steps inside, or (step
// null) the parts of a place that none of its steps holds.
export type Unit = { step: AssemblyStep | null; place: Place; ticked: boolean; items: string[]; needs: Need[]; gone: number };

export type StepReady = {
  // done; now = can be built; after = its parts are here, `after` comes first; waiting = parts
  // missing; gone = a part of it left CAD.
  state: "done" | "now" | "after" | "waiting" | "gone";
  after: AssemblyStep | null;
  before: AssemblyStep[]; // the steps it waits for, not built yet
  needs: Need[]; // a sub-assembly or system step: all of what's inside
  short: Need[]; // one per part
  gone: number;
  remade: number; // a ticked step's parts that are being made again
  more: { copies: number; here: boolean } | null; // a ticked step's: "2 more since it was built" (Harel, 2026-12-29)
  inside: { now: number } | null; // steps inside that can be built now
};

// `more`: a ticked step that only takes the copies CAD added since.
export type NowStep = { place: Place; step: AssemblyStep; n: number; more?: number };
export type PlaceReady = {
  now: NowStep[]; // this column's own steps and those of the places under it
  soon: NowStep[]; // what can be built straight after those, its parts here too (only steps whose needs are known)
  after: AssemblyStep[]; // this column's
  waiting: AssemblyStep[]; // this column's
  short: Need[]; // one per part, everything in the place
};
type Target = { place: Place } | { step: AssemblyStep };

export type Readiness = {
  known: boolean; // false: the parts came without their stock
  units: Unit[]; // in build order
  unitsOf: (s: AssemblyStep) => Unit[]; // what a step takes: a sub-assembly or system step, all of what's inside
  step: (s: AssemblyStep) => StepReady;
  place: (p: Place) => PlaceReady;
};

export function makeReadiness(book: Book, data: AssemblyData): Readiness {
  const parts = data.parts.filter((p): p is Stocked => !!p.stock);
  // Every length of a standard screw shares one key: a copy's own part is in `copyPart`.
  const rowOf = new Map<string, Stocked[]>();
  for (const p of parts) rowOf.set(`${p.systemId}|${p.key}`, [...(rowOf.get(`${p.systemId}|${p.key}`) ?? []), p]);
  const byId = new Map(parts.map((p) => [p.id, p]));
  const ownRow = (item: string) => byId.get(data.copyPart?.[item] ?? "");
  const rowsOfKey = new Map<string, Stocked[]>();
  for (const p of parts) rowsOfKey.set(p.key, [...(rowsOfKey.get(p.key) ?? []), p]);
  const inBom = new Set(data.parts.map((p) => p.key));

  const units = buildOrder(book);
  claim(units);
  hand(units, parts);
  // The page asks for the same steps many times over a draw.
  const states = new Map<string, "done" | "ready" | "waiting" | "gone">();
  const answers = new Map<string, StepReady>();

  // ---------- What each unit needs: every copy is claimed once, by the first unit that names it ----------
  function claim(list: Unit[]) {
    const claimed = new Map<string, number>(); // part id → copies
    const taken = new Set<string>(); // single copies, "<part id>#<copy>"
    const rowsFor = (u: Unit, key: string) => (u.place.systemId ? (rowOf.get(`${u.place.systemId}|${key}`) ?? []) : (rowsOfKey.get(key) ?? []));
    // A step names a whole part of which its sub-assembly holds only some copies: those copies.
    const itemsOf = (u: Unit) => {
      if (!u.place.sub) return u.items;
      const own = book.keys(u.place);
      return [...new Set(u.items.flatMap((i) => (itemCopy(i) || own.includes(i) ? [i] : own.filter((k) => itemKey(k) === i).length ? own.filter((k) => itemKey(k) === i) : [i])))];
    };
    // Named by some unit as a single copy: a whole part named elsewhere leaves it alone.
    const singles = new Map<string, Set<string>>(); // part id → copies
    const wholes = new Set<string>(); // part ids a system's or sub-assembly's step names whole
    for (const u of list)
      for (const i of itemsOf(u)) {
        const copy = itemCopy(i);
        const row = rowsFor(u, itemKey(i));
        const one = ownRow(i) ?? row.at(-1);
        if (copy && one) singles.set(one.id, (singles.get(one.id) ?? new Set()).add(copy));
        if (!copy && u.place.systemId && (u.step || u.place.sub)) for (const p of row) wholes.add(p.id);
      }
    for (const u of list) {
      const need = new Map<Stocked, number>();
      const take = (p: Stocked, n: number) => {
        const got = Math.min(n, p.qty - (claimed.get(p.id) ?? 0));
        if (got <= 0) return;
        claimed.set(p.id, (claimed.get(p.id) ?? 0) + got);
        need.set(p, (need.get(p) ?? 0) + got);
      };
      for (const i of itemsOf(u)) {
        const key = itemKey(i);
        const copy = itemCopy(i);
        if (!inBom.has(key)) {
          u.gone++;
          continue;
        }
        const rows = rowsFor(u, key);
        if (copy) {
          const p = ownRow(i) ?? rows.at(-1);
          if (!p || taken.has(`${p.id}#${copy}`)) continue;
          taken.add(`${p.id}#${copy}`);
          take(p, 1);
          continue;
        }
        for (const p of rows) {
          // The robot's own step gets what no system's step uses (one library bolt is in every system).
          if (!u.place.systemId && wholes.has(p.id)) continue;
          const left = [...(singles.get(p.id) ?? [])].filter((c) => !taken.has(`${p.id}#${c}`)).length;
          take(p, p.qty - (claimed.get(p.id) ?? 0) - left);
        }
      }
      u.needs = [...need].map(([part, copies]) => ({ part, copies, here: 0, inRobot: 0, short: 0, where: part.stock.where, due: part.stock.due, kept: null, more: 0 }));
    }
  }

  return {
    known: parts.length > 0,
    units,
    unitsOf: (s) => unitsOf({ step: s }),
    step: (s) => {
      const kept = answers.get(s.id) ?? stepReady(s);
      answers.set(s.id, kept);
      return kept;
    },
    place: placeReady,
  };

  // The units of a step (a sub-assembly or system step: everything inside) or of a place.
  function unitsOf(t: Target): Unit[] {
    const place = "place" in t ? t.place : standsFor(t.step);
    if ("step" in t && !place) return units.filter((u) => u.step?.id === t.step.id);
    if (!place?.systemId) return units;
    const own = "step" in t ? t.step.id : null;
    // A step standing for the place with nothing inside is itself the unit (its place is the parent's).
    return units.filter((u) => (u.place.systemId === place.systemId && (!place.sub || u.place.sub === place.sub)) || (!!u.step && (u.step.id === own || samePlace(standsFor(u.step), place))));
  }

  function plainState(s: AssemblyStep) {
    const kept = states.get(s.id) ?? stateOf(s);
    states.set(s.id, kept);
    return kept;
  }
  function stateOf(s: AssemblyStep): "done" | "ready" | "waiting" | "gone" {
    if (book.done(s)) return "done";
    const own = unitsOf({ step: s });
    if (own.some((u) => !u.ticked && u.gone)) return "gone";
    return shortOf(own).length ? "waiting" : "ready";
  }

  // The first step of a column that isn't done and can't be built yet: everything after it waits.
  function stopper(list: AssemblyStep[]): number {
    const i = list.findIndex((s) => !["done", "ready"].includes(plainState(s)));
    return i < 0 ? list.length : i;
  }

  // The steps a step waits for: of those it needs, the ones not built yet (Harel, 2027-01-01). When nobody
  // said what it needs, the step that stops its column. A sub-assembly or a system is built on its own
  // bench: the steps round it don't hold it.
  function waitsFor(s: AssemblyStep, list: AssemblyStep[]): AssemblyStep[] {
    if (standsFor(s)) return [];
    if (s.needs) return list.filter((x) => s.needs!.includes(x.id) && !book.done(x));
    const at = stopper(list);
    return list.indexOf(s) > at ? [list[at]] : [];
  }

  function stepReady(s: AssemblyStep): StepReady {
    const own = unitsOf({ step: s });
    const before = waitsFor(s, book.steps({ systemId: s.systemId, sub: s.subCode }));
    const inner = standsFor(s);
    const inSteps = inner ? book.steps(inner).length : 0;
    const base = plainState(s);
    return {
      state: base === "ready" ? (before.length ? "after" : "now") : base,
      after: base === "ready" ? (before[0] ?? null) : null,
      before: base === "done" ? [] : before,
      needs: own.flatMap((u) => u.needs),
      short: shortOf(own),
      gone: own.reduce((n, u) => n + (u.ticked ? 0 : u.gone), 0),
      remade: new Set(own.filter((u) => u.ticked).flatMap((u) => u.needs.filter((n) => n.here < n.copies && n.where.kind === "remade").map((n) => n.part.id))).size,
      more: moreOf(own),
      inside: inSteps ? { now: placeReady(inner!).now.length } : null,
    };
  }

  function placeReady(p: Place): PlaceReady {
    const list = book.steps(p);
    const out: PlaceReady = { now: [], soon: [], after: [], waiting: [], short: shortOf(unitsOf({ place: p })) };
    list.forEach((s, i) => {
      const state = plainState(s);
      const inner = standsFor(s);
      if (state === "done") {
        // Built, but CAD asks for more of a part since: on the list once they are here.
        const more = inner && book.steps(inner).length ? null : moreOf(unitsOf({ step: s }));
        if (more?.here) out.now.push({ place: p, step: s, n: i + 1, more: more.copies });
        return;
      }
      if (inner && book.steps(inner).length) {
        if (state !== "ready") out.waiting.push(s);
      } else if (state !== "ready") out.waiting.push(s);
      else {
        const before = waitsFor(s, list);
        if (!before.length) out.now.push({ place: p, step: s, n: i + 1 });
        else {
          out.after.push(s);
          if (s.needs && before.every((b) => [...out.now, ...out.soon].some((x) => x.step === b))) out.soon.push({ place: p, step: s, n: i + 1 });
        }
      }
    });
    // The places under it, whether or not a step here stands for them.
    const under: Place[] = !p.systemId
      ? book.systems.map((s) => ({ systemId: s.id, sub: null }))
      : p.sub
        ? []
        : (book.systems.find((s) => s.id === p.systemId)?.subs ?? []).map((x) => ({ systemId: p.systemId, sub: x.code }));
    for (const u of under) {
      const { now, soon } = placeReady(u);
      out.now.push(...now);
      out.soon.push(...soon);
    }
    return out;
  }
}

// How many copies ticked steps still take since CAD asked for more, and whether all of those are here.
function moreOf(units: Unit[]): StepReady["more"] {
  const needs = units.flatMap((u) => (u.ticked ? u.needs.filter((n) => n.more > 0) : []));
  return needs.length ? { copies: needs.reduce((n, x) => n + x.more, 0), here: needs.every((n) => n.here >= n.copies) } : null;
}

// How much CAD raised a part's amount since `at`.
function raisedSince(p: Stocked, at: string | undefined): number {
  const was = at ? p.amounts?.find((a) => a.at > at)?.was : undefined;
  return was === undefined ? 0 : Math.max(p.qty - was, 0);
}

const samePlace = (a: Place | null, b: Place) => !!a && placeKey(a) === placeKey(b);
const shortOf = (units: Unit[]) => merge(units.flatMap((u) => u.needs)).filter((n) => n.short > 0);

// One entry per part, its copies added up.
function merge(needs: Need[]): Need[] {
  const out = new Map<string, Need>();
  for (const n of needs) {
    const e = out.get(n.part.id);
    if (!e) out.set(n.part.id, { ...n });
    else {
      e.copies += n.copies;
      e.here += n.here;
      e.inRobot += n.inRobot;
      if (!e.short && n.short) Object.assign(e, { where: n.where, due: n.due });
      e.short += n.short;
      e.more += n.more;
      e.kept ??= n.kept;
    }
  }
  return [...out.values()];
}

// Every unit in the order the robot is built: down its column, into each system and sub-assembly
// where a step stands for it; then the systems no step stands for (they come sorted by name), and
// last what no step holds, sub-assemblies before their systems.
function buildOrder(book: Book): Unit[] {
  const out: Unit[] = [];
  const seen = new Set<string>();
  const unit = (step: AssemblyStep | null, place: Place, items: string[], ticked: boolean) => out.push({ step, place, ticked, items, needs: [], gone: 0 });
  const walk = (p: Place) => {
    if (seen.has(placeKey(p))) return;
    seen.add(placeKey(p));
    for (const s of book.steps(p)) {
      const inner = standsFor(s);
      if (!inner) unit(s, p, s.partKeys, book.done(s));
      else if (book.steps(inner).length) walk(inner);
      else if (!seen.has(placeKey(inner))) {
        seen.add(placeKey(inner));
        // Nothing written inside: the step holds all of its parts, and its sub-assemblies'.
        unit(s, inner, book.keys(inner), book.done(s));
      }
    }
  };
  walk(ROBOT);
  for (const s of book.systems) walk({ systemId: s.id, sub: null });
  for (const s of book.systems) for (const x of s.subs) walk({ systemId: s.id, sub: x.code });
  // In a finished place the parts no step names went in with the rest.
  const finished = (p: Place) => {
    const list = book.steps(p);
    return list.length > 0 && list.every(book.done);
  };
  for (const s of book.systems) for (const x of s.subs) unit(null, { systemId: s.id, sub: x.code }, x.keys, finished({ systemId: s.id, sub: x.code }));
  for (const s of book.systems) unit(null, { systemId: s.id, sub: null }, s.keys, finished({ systemId: s.id, sub: null }));
  return out;
}

export const pileKey = (p: Stocked) => (p.stock.item ? `item:${p.stock.item}` : p.id);

// Hands the copies that are here to the units: the ticked ones took theirs, then in build order.
// The robot's parts of one inventory item are one pile.
function hand(units: Unit[], parts: Stocked[]) {
  type Pile = { left: number; robot: number; rows: Stocked[]; got: { copies: number; step: AssemblyStep }[] };
  const piles = new Map<string, Pile>();
  for (const p of parts) {
    const pile = piles.get(pileKey(p)) ?? { left: 0, robot: 0, rows: [], got: [] };
    pile.left += p.stock.have;
    pile.robot += p.stock.inRobot;
    pile.rows.push(p);
    piles.set(pileKey(p), pile);
  }
  for (const ticked of [true, false])
    for (const u of units) {
      if (u.ticked !== ticked) continue;
      for (const n of u.needs) {
        const pile = piles.get(pileKey(n.part))!;
        n.here = Math.min(n.copies, pile.left);
        pile.left -= n.here;
        n.inRobot = Math.min(n.here, pile.robot);
        pile.robot -= n.inRobot;
        if (ticked) {
          // A step of single copies holds what it held; only one that names the part whole takes more.
          if (u.items.includes(n.part.key)) n.more = Math.min(raisedSince(n.part, u.step?.tick?.at), n.copies - n.inRobot);
          continue;
        }
        n.short = n.copies - n.here;
        const loose = n.here - n.inRobot;
        if (n.short) {
          const kept = pile.got.at(-1);
          if (kept) n.kept = { step: kept.step, copies: Math.min(kept.copies, n.short) };
          // In a shared pile the missing copies are on the card that is short, not always this one.
          const from = n.part.stock.have < n.part.qty ? n.part : (pile.rows.find((r) => r.stock.have < r.qty) ?? n.part);
          Object.assign(n, { where: from.stock.where, due: from.stock.due });
        }
        if (loose && u.step) pile.got.push({ copies: loose, step: u.step });
      }
    }
}

// ---------- The other way round: the parts that hold up the most steps ----------

// For To Fab's Next up: per part, how it holds up the build. Suggested order: lastFor, steps, first.
// Part ids are unique, so several robots' maps can be joined.
export type Blocking = {
  copies: number; // copies the steps still miss
  steps: number; // steps not ticked that wait for it
  lastFor: number; // of those, the ones that miss nothing else: making it frees them
  first: number; // the earliest of those steps, by its place in build order
};

export function blockingParts(r: Pick<Readiness, "units">): Map<string, Blocking> {
  const out = new Map<string, Blocking>();
  r.units.forEach((u, at) => {
    if (!u.step || u.ticked) return;
    const short = u.needs.filter((n) => n.short > 0);
    for (const n of short) {
      const e = out.get(n.part.id) ?? { copies: 0, steps: 0, lastFor: 0, first: at };
      e.copies += n.short;
      e.steps++;
      if (short.length === 1) e.lastFor++;
      out.set(n.part.id, e);
    }
  });
  return out;
}

// ---------- In words ----------

// The missing parts grouped by where they are, most first: "2 at the CNC, 1 on order (12 Feb)".
// `due`: when the last of them comes, only when every one has a date; one that should have come
// before `today` (yyyy-mm-dd) comes first, since nobody knows when it will.
export type Group = { key: string; where: Where; due: string | null; needs: Need[] };
export function byWhere(short: Need[], today = ""): Group[] {
  const out = new Map<string, Group>();
  for (const n of short) {
    const key = n.where.kind === "machine" ? `machine:${n.where.name}` : n.where.kind;
    const g = out.get(key);
    if (g) g.needs.push(n);
    else out.set(key, { key, where: n.where, due: null, needs: [n] });
  }
  for (const g of out.values()) {
    const dates = g.needs.flatMap((n) => n.due ?? []).sort();
    if (dates[0] < today) g.due = dates[0];
    else if (dates.length === g.needs.length) g.due = dates.at(-1)!;
  }
  return [...out.values()].sort((a, b) => b.needs.length - a.needs.length);
}

const WORDS: Record<Exclude<Where["kind"], "machine">, string> = {
  unreleased: "not released",
  production: "in production",
  post: "in post processing",
  qa: "at QA",
  remade: "being remade",
  unordered: "not ordered",
  orderlist: "on the order list",
  route: "on order",
  arrived: "arrived, not put away",
  shelf: "not on the shelf",
};
export const whereText = (w: Where) => (w.kind === "machine" ? (w.factory ? `at ${w.name}` : `at the ${w.name}`) : WORDS[w.kind]);
