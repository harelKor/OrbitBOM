// The page's side of apartWorker.ts: asks in parts ("<key>#<copy>"), answers in promises.
import { MeshBVH } from "three-mesh-bvh";
import type { SceneTools } from "@/components/dashboard/ModelCanvas";
import type { TakeMove } from "@/lib/assembly/apart";
import type { V3 } from "@/lib/assembly/guide";
import type { Inst } from "@/lib/check/connections";
import { cylinders } from "@/lib/check/features";
import type { ApartAnswers, ApartAsk, ApartReply, ApartShape } from "./apartWorker";

export type KeyPlan = { screws: number; moves: TakeMove[]; with: string[]; by: string[] }; // with: what comes off on the part
export type ApartClient = {
  // `held`: the screws that hold it, at once, before the way out is known. The same question again (a part
  // tapped after the mouse rested on it) has the same answer waiting. Null when it couldn't be worked out.
  plan: (parts: readonly string[], there: ReadonlySet<string>, screws?: boolean, held?: (screws: string[]) => void) => Promise<KeyPlan | null>;
  ahead: (part: string, there: ReadonlySet<string>) => void; // it may be tapped next
  others: (copies: readonly string[], there: ReadonlySet<string>) => Promise<KeyPlan | null>;
  bunch: (parts: readonly string[], there: ReadonlySet<string>) => Promise<string[] | null>;
  swap: (first: readonly string[], then: readonly TakeMove[], after: readonly string[]) => Promise<{ by: string | null } | null>;
  look: (parts: readonly string[], there: readonly string[], out: V3 | null, from: V3) => Promise<V3 | null>;
  touching: () => ReadonlyMap<string, readonly string[]> | null; // null until it is worked out
  dispose: () => void;
};

const rest = (ms = 0) => new Promise((r) => setTimeout(r, ms));
type Asks = { [K in ApartAsk["kind"]]: Extract<ApartAsk, { kind: K }> };

function worker(onTouching?: (pairs: [number, number][]) => void) {
  const w = new Worker(new URL("./apartWorker.ts", import.meta.url), { type: "module" });
  const waiting = new Map<number, { done: (v: unknown) => void; held?: (s: number[]) => void }>();
  let n = 0;
  const failAll = () => {
    waiting.forEach((x) => x.done(null));
    waiting.clear();
  };
  w.onerror = failAll;
  w.onmessage = (e: MessageEvent<ApartReply>) => {
    const m = e.data;
    if (m.kind === "touching") return onTouching?.(m.pairs);
    const x = waiting.get(m.id);
    if (m.kind === "held") return x?.held?.(m.screws);
    waiting.delete(m.id);
    x?.done(m.kind === "done" ? { answer: m.answer } : null);
  };
  return {
    ask: <K extends ApartAsk["kind"]>(q: Asks[K], held?: (s: number[]) => void) =>
      new Promise<{ answer: ApartAnswers[K] } | null>((done) => {
        const id = ++n;
        waiting.set(id, { done: done as (v: unknown) => void, held });
        w.postMessage({ ...q, id });
      }),
    busy: () => waiting.size > 0,
    dispose: () => {
      w.terminate();
      failAll();
    },
  };
}

// Ready once the round features of every part are read (the viewer's workers send them a little after the
// model is drawn) and the two workers hold the model. `off`: the window closed meanwhile.
export async function openApart(tools: SceneTools, nameOf: (copy: string) => string, off: () => boolean): Promise<ApartClient | null> {
  await tools.whenLoaded();
  const list: Inst[] = tools.shotCopies();
  for (let i = 0; i < 300 && list.some((c) => !c.geometry.userData.topology); i++) {
    if (off()) return null;
    await rest(100);
  }
  const shapeOf = new Map<Inst["geometry"], number>();
  const shapes: ApartShape[] = [];
  let slice = performance.now();
  for (const { geometry: g } of list) {
    if (shapeOf.has(g) || !g.boundsTree) continue;
    shapeOf.set(g, shapes.length);
    shapes.push({
      positions: g.attributes.position.array as Float32Array,
      index: g.index!.array as Uint32Array,
      bvh: MeshBVH.serialize(g.boundsTree as MeshBVH, { cloneBuffers: false }).roots as ArrayBuffer[],
      cyls: cylinders(g).map((c) => ({ ...c, a: { x: c.a.x, y: c.a.y, z: c.a.z }, b: { x: c.b.x, y: c.b.y, z: c.b.z } })),
    });
    if (performance.now() - slice > 12) {
      await rest();
      if (off()) return null;
      slice = performance.now();
    }
  }
  const copies = list.filter((c) => shapeOf.has(c.geometry));
  const keys = copies.map((c) => c.key);
  const at = new Map(keys.map((k, i) => [k, i]));
  const nums = (ks: Iterable<string>) => [...ks].flatMap((k) => at.get(k) ?? []);
  const key = (i: number) => keys[i];
  const moves = (ms: readonly TakeMove<number>[]): TakeMove[] => ms.map((m) => ({ copies: m.copies.map(key), out: m.out }));

  let touching: Map<string, string[]> | null = null;
  const now = worker();
  const later = worker((pairs) => {
    const map = new Map<string, string[]>(keys.map((k) => [k, []]));
    for (const [a, b] of pairs) {
      map.get(key(a))!.push(key(b));
      map.get(key(b))!.push(key(a));
    }
    touching = map;
  });
  const model = (t: boolean): Asks["open"] => ({ kind: "open", shapes, copies: copies.map((c) => ({ name: nameOf(c.key), shape: shapeOf.get(c.geometry)!, at: c.matrix.toArray() })), touching: t });
  const [ok] = await Promise.all([now.ask<"open">(model(false)), later.ask<"open">(model(true))]);
  if (off() || !ok) {
    now.dispose();
    later.dispose();
    return null;
  }

  // Answers kept while nothing changes: `there` is a new set each time something does.
  type Kept = { held: string[] | null; tell: Set<(s: string[]) => void>; plan: Promise<KeyPlan | null> };
  let kept: { there: ReadonlySet<string>; plans: Map<string, Kept> } | null = null;
  const ask = (who: ReturnType<typeof worker>, parts: readonly string[], there: ReadonlySet<string>, screws: boolean): Kept => {
    if (kept?.there !== there) kept = { there, plans: new Map() };
    const id = `${screws}|${[...parts].sort().join("|")}`;
    const was = kept.plans.get(id);
    if (was) return was;
    const mine: Kept = { held: null, tell: new Set(), plan: Promise.resolve(null) };
    mine.plan = who
      .ask<"plan">({ kind: "plan", parts: nums(parts), there: nums(there), screws }, (s) => {
        mine.held = s.map(key);
        mine.tell.forEach((f) => f(mine.held!));
      })
      .then((r) => r && { screws: r.answer.screws, moves: moves(r.answer.moves), with: r.answer.with.map(key), by: r.answer.by.map(key) });
    kept.plans.set(id, mine);
    return mine;
  };
  return {
    plan: (parts, there, screws = true, held) => {
      const k = ask(now, parts, there, screws);
      if (held) {
        if (k.held) held(k.held);
        else k.tell.add(held);
      }
      return k.plan;
    },
    ahead: (part, there) => {
      if (!later.busy() && !now.busy()) ask(later, [part], there, true);
    },
    others: async (cs, there) => {
      const r = await later.ask<"others">({ kind: "others", copies: nums(cs), there: nums(there) });
      return r && { screws: r.answer.screws, moves: moves(r.answer.moves), with: [], by: [] };
    },
    bunch: async (parts, there) => (await now.ask<"bunch">({ kind: "bunch", parts: nums(parts), there: nums(there) }))?.answer.map(key) ?? null,
    swap: async (first, then, after) => {
      const r = await now.ask<"swap">({ kind: "swap", first: nums(first), then: then.map((m) => ({ copies: nums(m.copies), out: m.out })), after: nums(after) });
      return r && { by: r.answer === null ? null : key(r.answer) };
    },
    look: async (parts, there, out, from) => (await later.ask<"look">({ kind: "look", parts: nums(parts), there: nums(there), out, from }))?.answer ?? null,
    touching: () => touching,
    dispose: () => {
      now.dispose();
      later.dispose();
    },
  };
}
