// A tick, "I'm on it" or a step taken back changes a few rows, so the Assembly page puts those rows in its
// own data instead of being drawn again by the server for every phone (Harel, 2026-12-31: ten phones at the
// bench made each tick cost about twelve page renders). The press's answer and the ticks route
// (api/robots/<id>/assembly/ticks) both send a Live. Pure.
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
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
