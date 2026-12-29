"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { calm } from "../ShotStage";
import type { SceneTools } from "@/components/dashboard/ModelCanvas";
import { toast } from "@/components/ui/Toaster";
import { cameBack, changeSub, copiesOfGroup, emptyColumn, hanging, newStep, putBack, setDir, stillThere, swap, takeOff, takeSub, takenOf, type Column, type Group, type Take, type TakeMove } from "@/lib/assembly/apart";
import { itemKey } from "@/lib/assembly/copies";
import type { Place } from "@/lib/assembly/groups";
import type { V3 } from "@/lib/assembly/guide";
import { openApart, type ApartClient, type KeyPlan } from "./apartClient";
import { keepWork, keptWork } from "./kept";

// What "Take it apart" does (Harel, 2026-12-29), without the window: what is off, the question a tap
// raised, what is offered after it. The window is TakeApart.tsx, the maths apartWorker.ts.

// A tap's question: `held` its screws as soon as they are known, `plan` once its way out is.
export type Ask = { parts: string[]; sub: boolean; held: string[]; plan: KeyPlan | null; go: boolean };
export type Offer = { kind: "same" | "loose"; n: number; plan: KeyPlan };
type Work = { column: Column; past: Column[] };

let made = 0;
const newId = () => `${Date.now().toString(36)}-${++made}`;
const none: readonly string[] = [];
// The view's axes (metres, Y up) as Onshape's, where a picture's direction is kept.
const inCad = ([x, y, z]: V3): V3 => [x, -z, y];

export function useApart({ robotId, place, tools, offered, fixed, nameOf, alone, setAlone }: { robotId: string; place: Place; tools: SceneTools | null; offered: ReadonlySet<string>; fixed: readonly string[]; nameOf: (copy: string) => string; alone: boolean; setAlone: (on: boolean) => void }) {
  const [work, setWork] = useState<Work>(() => {
    const kept = keptWork(robotId, place);
    return { column: kept ? stillThere(kept.column, offered) : emptyColumn(), past: [] };
  });
  const [inside, setInside] = useState<string | null>(null); // the sub-assembly being taken apart
  const [client, setClient] = useState<ApartClient | null>(null);
  const [failed, setFailed] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [pick, setPick] = useState<readonly string[]>(none);
  const [offer, setOffer] = useState<Offer | null>(null);
  const { column } = work;

  const sub: Group | null = (inside && column.groups.find((g) => g.id === inside && g.sub)) || null;
  const own = sub?.sub?.column ?? column; // the list being added to
  // What can still come off here, and all that stands there with it.
  // By what they hold, not by the list's object: a renamed step leaves the answers worked out ahead alone.
  const offKeys = [...takenOf(own)].join("|");
  const subKeys = sub ? copiesOfGroup(sub).join("|") : "";
  const left = useMemo(() => {
    const off = new Set(offKeys.split("|"));
    return new Set((subKeys ? subKeys.split("|") : [...offered]).filter((c) => !off.has(c)));
  }, [offKeys, subKeys, offered]);
  const there = useMemo<ReadonlySet<string>>(() => (subKeys ? left : new Set([...left, ...fixed])), [left, subKeys, fixed]);
  const gone = useMemo(() => [...offered, ...fixed].filter((c) => !there.has(c)), [there, offered, fixed]);

  // The newest of everything, for answers that come later.
  const now = useRef({ work, own, sub, left, there, gone, ask, client, tools, alone, nameOf, offered, fixed });
  useEffect(() => {
    now.current = { work, own, sub, left, there, gone, ask, client, tools, alone, nameOf, offered, fixed };
  });
  const turn = useRef(0); // a newer tap makes an older one's answer late

  useEffect(() => {
    if (!tools) return;
    let off = false;
    let mine: ApartClient | null = null;
    openApart(tools, (c) => now.current.nameOf(c), () => off).then(
      (c) => {
        if (off) return c?.dispose();
        if (c) setClient((mine = c));
        else setFailed(true);
      },
      () => !off && setFailed(true),
    );
    return () => {
      off = true;
      mine?.dispose();
      setClient(null);
    };
  }, [tools]);

  useEffect(() => keepWork(robotId, place, { column, alone }), [robotId, place, column, alone]);

  // The 3D follows the list: what is gone, with the ways of what just left or came back.
  const moving = useRef<{ out?: readonly TakeMove[]; back?: readonly TakeMove[] }>({});
  useEffect(() => {
    if (!tools) return;
    tools.apartShow(gone, calm() ? undefined : moving.current);
    moving.current = {};
  }, [tools, gone]);

  // A sub-assembly opened to be taken apart fills the view, and the whole system does again after it.
  const seen = useRef(subKeys);
  useEffect(() => {
    if (seen.current === subKeys) return;
    seen.current = subKeys;
    if (subKeys) tools?.zoomTo(subKeys.split("|"));
    else tools?.view("fit");
  }, [tools, subKeys]);

  const drop = useCallback(() => {
    turn.current++;
    setAsk(null);
    setPick(none);
    setOffer(null);
  }, []);
  const change = useCallback(
    (f: (own: Column) => Column, move: typeof moving.current = {}) => {
      const { sub: s } = now.current;
      moving.current = move;
      setWork((w) => {
        const next = s ? changeSub(w.column, s.id, f) : f(w.column);
        return next === w.column ? w : { column: next, past: [...w.past.slice(-199), w.column] };
      });
    },
    [],
  );

  // What to offer after a take: the other copies of the part, or what hung on to it.
  const after = useCallback(async (parts: readonly string[], was: { there: ReadonlySet<string>; left: ReadonlySet<string> }, took: readonly string[]) => {
    const { client: c, fixed: base, sub: s } = now.current;
    if (!c) return;
    const mine = turn.current;
    const off = new Set(took);
    const next = new Set([...was.there].filter((x) => !off.has(x)));
    const mayGo = (x: string) => was.left.has(x) && !off.has(x);
    const touching = c.touching();
    const loose = touching ? hanging(next, touching, new Set(s ? [] : base), took).filter(mayGo) : [];
    const key = itemKey(parts[0]);
    const same = parts.every((p) => itemKey(p) === key) ? [...was.left].filter((x) => itemKey(x) === key && mayGo(x)) : [];
    for (const [kind, copies] of [["loose", loose], ["same", same]] as const) {
      if (!copies.length) continue;
      const plan = await c.others(copies, next);
      if (mine !== turn.current) return;
      const n = plan ? plan.moves.flatMap((m) => m.copies).filter((x) => copies.includes(x)).length : 0;
      if (plan && n) return setOffer({ kind, n, plan });
    }
  }, []);

  const take = useCallback(
    (parts: readonly string[], plan: KeyPlan, asSub: string | null = null) => {
      const { tools: t, client: c, there: was, left: could, alone: each } = now.current;
      if (!t || !plan.moves.length) return;
      const dir = inCad(t.shotPose().dir as V3);
      const all = plan.moves.flatMap((m) => m.copies);
      const id = newId();
      drop();
      if (asSub !== null) {
        // The screws that held it are a step before it: the bunch itself goes in as one piece.
        const [first, last] = [plan.moves.slice(0, -1), plan.moves.at(-1)!];
        change((col) => {
          let x = newStep(col);
          if (first.length) x = newStep(takeOff(x, { id: `${id}s`, moves: first, by: [], dir }, `${id}gs`));
          return takeSub(x, { id, moves: [last], by: plan.by, dir }, `${id}g`, asSub);
        }, { out: plan.moves });
      } else {
        const it: Take = { id, moves: plan.moves, by: plan.by, dir };
        change((col) => takeOff(col, it, `${id}g`, each), { out: plan.moves });
        void after(parts, { there: was, left: could }, all);
      }
      // The picture is taken the way the member was looking, or from where the parts show.
      const main = plan.moves.at(-1)!;
      const show = plan.screws ? [...main.copies, ...plan.moves[0].copies] : main.copies;
      void c?.look(show, [...was].filter((x) => !all.includes(x)), main.out.at(-1) ?? null, dir).then((d) => {
        if (!d || !now.current.client) return;
        setWork((w) => ({ column: setDir(w.column, id, d), past: w.past }));
      });
    },
    [change, drop, after],
  );

  // A tap: its screws are offered, or it goes at once.
  const begin = useCallback(
    async (parts: readonly string[], asSub = false) => {
      const { client: c } = now.current;
      drop();
      const mine = turn.current;
      const late = () => mine !== turn.current;
      setAsk({ parts: [...parts], sub: asSub, held: [], plan: null, go: false });
      if (!c) return; // taken up once the maths is ready
      const { there: t, left: could } = now.current;
      let whole = [...parts];
      if (asSub) {
        whole = ((await c.bunch(parts, t)) ?? whole).filter((x) => could.has(x));
        if (late()) return;
        setAsk((a) => a && { ...a, parts: whole });
      }
      const plan = await c.plan(whole, t, true, (held) => !late() && held.length && setAsk((a) => a && { ...a, held }));
      if (late()) return;
      if (!plan) {
        drop();
        return toast("Couldn't work out its way out. Try again.", true);
      }
      const go = now.current.ask?.go;
      if (!asSub && !plan.by.length && !plan.with.length && (!plan.screws || go)) return take(whole, plan);
      setAsk((a) => a && { ...a, plan, go: false });
    },
    [drop, take],
  );
  // Tapped while the parts were still being read: goes on by itself.
  useEffect(() => {
    if (!client || !now.current.ask || now.current.ask.plan) return;
    const { parts, sub: asSub } = now.current.ask;
    const t = setTimeout(() => void begin(parts, asSub), 0);
    return () => clearTimeout(t);
  }, [client, begin]);

  const yes = useCallback(
    (name?: string) => {
      const a = now.current.ask;
      if (!a) return;
      if (a.plan) take(a.parts, a.plan, a.sub ? (name ?? "") : null);
      else if (!a.sub) setAsk({ ...a, go: true });
    },
    [take],
  );
  const takeOffer = useCallback(() => {
    if (!offer) return;
    const plan = offer.plan;
    take(plan.moves.at(-1)!.copies, plan);
  }, [offer, take]);

  const undo = useCallback(() => {
    drop();
    const w = now.current.work;
    const s = now.current.sub;
    const prev = w.past.at(-1) ?? (s?.sub?.column.groups.length ? changeSub(w.column, s.id, putBack) : putBack(w.column));
    if (prev === w.column) return;
    const inner = s && (prev.groups.find((g) => g.id === s.id)?.sub?.column ?? null);
    moving.current = { back: s && inner ? cameBack(s.sub!.column, inner) : cameBack(w.column, prev) };
    if (s && !inner) setInside(null);
    setWork({ column: prev, past: w.past.slice(0, -1) });
  }, [drop]);

  // Two steps change places, when they can still be built.
  const reorder = useCallback(
    async (id: string) => {
      const { own: col, client: c, there: t, nameOf: name } = now.current;
      const i = col.groups.findIndex((g) => g.id === id);
      const [g, before] = [col.groups[i], col.groups[i + 1]];
      if (!g || !before) return;
      if (!c) return toast("Still reading the parts. Try again in a moment.");
      // What stood there once both had come off: what does now, and what came off after them.
      const r = await c.swap(copiesOfGroup(g), before.takes.flatMap((x) => x.moves), [...t, ...col.groups.slice(i + 2).flatMap(copiesOfGroup)]);
      if (!r) return toast("Couldn't check that order. Try again.", true);
      if (r.by !== null) return toast(`They can't change places: ${name(r.by)} is in the way.`, true);
      change((x) => swap(x, id));
    },
    [change],
  );

  const startOver = useCallback(() => {
    drop();
    setInside(null);
    const w = now.current.work;
    setWork({ column: emptyColumn(), past: [...w.past, w.column] });
  }, [drop]);
  const enter = useCallback(
    (id: string | null) => {
      drop();
      setInside(id);
    },
    [drop],
  );
  const toggle = useCallback((keys: readonly string[], on?: boolean) => {
    turn.current++;
    setAsk(null);
    setOffer(null);
    const could = now.current.left;
    setPick((p) => {
      const set = new Set(p);
      for (const k of keys) {
        if (!could.has(k)) continue;
        if (on ?? !set.has(k)) set.add(k);
        else set.delete(k);
      }
      return [...set];
    });
  }, []);

  return {
    column, own, sub, left, there, ask, pick, offer, failed, alone,
    ready: !!client,
    canUndo: work.past.length > 0 || column.groups.length > 0,
    ahead: useCallback((part: string) => now.current.left.has(part) && now.current.client?.ahead(part, now.current.there), []),
    begin, yes, drop, toggle, takeOffer, undo, reorder, startOver, enter, change, setAlone,
    // Not a thing to undo: Undo always puts parts back (or takes back a change in the list).
    close: useCallback(() => {
      const { sub: s } = now.current;
      setWork((w) => ({ ...w, column: s ? changeSub(w.column, s.id, newStep) : newStep(w.column) }));
    }, []),
  };
}
export type Apart = ReturnType<typeof useApart>;
