// A tick, "I'm on it" or a step taken back changes a few rows, so the Assembly page puts those rows in its
// own data instead of being drawn again by the server for every phone (Harel, 2026-12-31: ten phones at the
// bench made each tick cost about twelve page renders). The press's answer and the ticks route
// (api/robots/<id>/assembly/ticks) both send a Live. Pure.
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { short } from "./guide";
import { seenSubs } from "./view";
import type { Worker } from "./working";

export type Live = {
  ticks?: Record<string, AssemblyStep["tick"]>; // step id → its tick now (null: not done)
  working?: Record<string, Worker>; // the whole robot's: a step not in it has nobody on it
  inRobot?: Record<string, number>; // part id → copies in the robot now
  allParts?: boolean; // inRobot lists every part with copies in: the rest have none
};

// A newer Live on top of an older one.
export function mergeLive(a: Live, b: Live): Live {
  return {
    ticks: { ...a.ticks, ...b.ticks },
    working: b.working ?? a.working,
    inRobot: b.allParts ? { ...b.inRobot } : { ...a.inRobot, ...b.inRobot },
    allParts: !!(a.allParts || b.allParts),
  };
}

// A part's stock with its In Robot count moved. `have` counts the copies in the robot too (stock.ts), so it
// grows with them; taken out, they're still here, except for a part whose only copies here were in the robot.
export function withInRobot<S extends { have: number; inRobot: number; inStock: boolean }>(stock: S, n: number, need: number): S {
  const inRobot = Math.min(Math.max(n, 0), Math.max(need, 0));
  if (inRobot === stock.inRobot) return stock;
  const have = stock.inStock || stock.have > stock.inRobot ? Math.min(Math.max(need, 0), Math.max(stock.have, inRobot)) : inRobot;
  return { ...stock, inRobot, have };
}

const sameWorker = (a: Worker | undefined, b: Worker | undefined) => a === b || (!!a && !!b && a.id === b.id && a.since === b.since && a.by === b.by);
const sameTick = (a: AssemblyStep["tick"], b: AssemblyStep["tick"]) => a === b || (!!a && !!b && a.at === b.at && a.by === b.by);

// The page's data with the Live in it. What didn't change stays the same object, so memoized cards skip it.
export function withLive(data: AssemblyData, live: Live): AssemblyData {
  let moved = false;
  const steps = data.steps.map((s) => {
    const tick = live.ticks && s.id in live.ticks ? live.ticks[s.id] : s.tick;
    const working = live.working ? live.working[s.id] : s.working;
    if (sameTick(tick, s.tick) && sameWorker(working, s.working)) return s;
    moved = true;
    const next: AssemblyStep = { ...s, tick, working };
    if (!working) delete next.working;
    return next;
  });
  const parts = data.parts.map((p) => {
    const n = live.inRobot?.[p.id] ?? (live.allParts ? 0 : undefined);
    if (n === undefined || !p.stock) return p;
    const stock = withInRobot(p.stock, n, p.qty);
    if (stock === p.stock) return p;
    moved = true;
    return { ...p, stock };
  });
  return moved ? { ...data, steps, parts } : data;
}

// Whether the server's steps are still the ones on the page (none added, removed or edited): only then can
// its ticks be put in. Claude's drafts, which only CAD's page holds, never count.
export function sameSteps(data: AssemblyData, server: readonly { id: string; updatedAt: string }[]): boolean {
  const mine = new Map(data.steps.flatMap((s) => (s.draft ? [] : [[s.id, s.updatedAt ?? ""] as const])));
  return mine.size === server.length && server.every((s) => mine.get(s.id) === s.updatedAt);
}

// ---------- When the page has to be read again ----------

// Every column's order, and each sub-assembly's name and parts, in a word: none of them changes a step's own
// save time, and an editor open on a moved step has nothing to be told about (Harel, 2026-12-31). The same
// from the page's data and from the server; drafts and what is in them don't count. `steps` in their order.
type Laid = { steps: readonly Pick<AssemblyStep, "id" | "systemId" | "subCode" | "kind" | "subRef" | "draft">[]; subs: AssemblyData["subs"]; subItems?: AssemblyData["subItems"] };
export function layoutWord({ steps, subs, subItems = [] }: Laid): string {
  const on = seenSubs(steps);
  const columns = new Map<string, string[]>();
  for (const s of steps) {
    if (s.draft || !on(s.systemId, s.subCode)) continue;
    const key = `${s.systemId}:${s.subCode}`;
    columns.set(key, [...(columns.get(key) ?? []), s.id]);
  }
  const names = subs.filter((x) => on(x.systemId, x.code));
  const there = new Set(names.map((x) => `${x.systemId}:${x.code}`));
  const items = subItems.filter((x) => there.has(`${x.systemId}:${x.code}`)).map((x) => `${x.systemId}:${x.code}:${x.item}`);
  return short(JSON.stringify([[...columns].map((c) => JSON.stringify(c)).sort(), names.map((x) => [x.systemId, x.code, x.name]), items.sort()]));
}

export type Words = { layout?: string; stock?: string }; // left out: not known (an older server, the sandbox)
// Parts arrive, pass QA and move all day in the season: the page is read for them every two minutes at most,
// and when the tablet wakes. A new order of the steps is read at once, as an edited step is.
export const STOCK_EVERY_MS = 2 * 60_000;
// `asked`: the server's words the page was read for last, so never twice for the same answer.
export function behind(page: Words, server: Words, asked: Words, at: { woke: boolean; sinceStock: number }): boolean {
  const moved = (k: keyof Words) => !!server[k] && !!page[k] && server[k] !== page[k] && server[k] !== asked[k];
  return moved("layout") || (moved("stock") && (at.woke || at.sinceStock >= STOCK_EVERY_MS));
}

// On whatever would lose its place if the page was read under it: the step editor, Take it apart, a film
// that is playing, each marked with it. It is read once they are done.
export const KEEPS_PAGE = "data-keeps-page";
