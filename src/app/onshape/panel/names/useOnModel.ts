"use client";

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CardPart } from "@/components/bom/types";
import { matchParts, partIdOf, plainName, type Match } from "@/lib/naming/onModel";
import type { RobotModel } from "@/lib/model/build";
import type { V3 } from "@/lib/model/topology";
import type { DrawItem, PinMark } from "@/lib/panel/bridge";
import { drawingOf } from "../live/overlay";
import type { Bridge } from "../live/useBridge";

// The naming draft on Onshape's model: which of its parts are ours, each coloured by its section, and the parts the
// member presses there.
const LAYER = "names";
export const UNNAMED = "#4b5563"; // dark, apart from Onshape's own light grey and from every section's colour
const STRONG = 0.92;
const QUIET = 0.5; // the other sections, while one is being filled
const STILL = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const ONCE = 300; // the picks the bridge tells at a time (extension/onshape.js)

export type Box = { c: [number, number, number]; half: number }; // mm, in the part's own frame
// A copy in the open tab: `id` its BOM part, `shape` its kept mesh (null: none was kept).
type Copy = { key: string; id: string | null; t: number[]; shape: string | null };
type Tab = { at: string; names: Map<string, string>; copies: { key: string; t: number[] }[] };

const middle = (t: number[], c: V3): V3 => [0, 1, 2].map((r) => t[r * 4] * c[0] + t[r * 4 + 1] * c[1] + t[r * 4 + 2] * c[2] + t[r * 4 + 3] * 1000) as unknown as V3;

export function useOnModel(
  b: Bridge,
  { robotId, systemId, parts, colors, active, codes, focus, onPicked }: {
    robotId: string;
    systemId: string;
    parts: CardPart[];
    colors: Record<string, string>; // part → its section's colour, for those in the draft
    active: string[] | null; // the open section's parts: bright, with their numbers beside them
    codes: (id: string) => string;
    focus: string | null; // the row pressed: Onshape's own orange shows on it
    onPicked: (ids: string[], more: { unknown: number; full: boolean }) => boolean; // true = taken, so they're let go in Onshape
  },
) {
  const { ask, tell, shown, bridge } = b;
  const on = bridge >= 2;
  const at = on && b.place && b.place.kind !== "other" ? `${b.place.did}/${b.place.wvm}/${b.place.wvmid}/${b.place.eid}` : null;
  const kind = b.place?.kind;
  const [tab, setTab] = useState<Tab | null>(null);
  const [model, setModel] = useState<RobotModel | null | undefined>(undefined); // undefined: still read
  const [failed, setFailed] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  // The open tab's parts where they are now.
  const readTab = useCallback(async () => {
    if (!at) return;
    const [did, , , eid] = at.split("/");
    try {
      const copies = kind === "assembly" ? (await ask("copies", { fresh: true })).map((c) => ({ key: c.key, t: c.t, name: plainName(c.name) })) : (await ask("parts")).map((p) => ({ key: `${did}:${eid}:${p.partId}`, t: STILL, name: p.name.trim() }));
      setTab({ at, names: new Map(copies.map((c) => [c.key, c.name])), copies });
      setFailed(null);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : "Onshape's parts couldn't be read.");
    }
  }, [ask, at, kind]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- answers arrive from Onshape later
    void readTab();
  }, [readTab]);
  useEffect(() => {
    if (!on) return;
    let live = true;
    fetch(`/api/robots/${robotId}/model?system=${systemId}`)
      .then(async (r) => {
        if (!r.ok) throw new Error();
        return ((await r.json()) as { model: RobotModel | null }).model;
      })
      .then(
        (m) => live && setModel(m),
        () => live && setFailed("OrbitParts' 3D model couldn't be loaded."),
      );
    return () => {
      live = false;
    };
  }, [on, robotId, systemId, tries]);

  const here = tab && tab.at === at ? tab : null;
  // Spare copies and parts added by hand aren't Onshape's.
  const real = useMemo(() => parts.filter((p) => p.modelKey && !p.isManual && !p.spareOf && !p.removedFromCadAt), [parts]);
  const match = useMemo<Map<string, Match>>(() => (here ? matchParts(real.map((p) => ({ id: p.id, key: p.modelKey ?? null, names: [p.onshapeName, p.pushedName, p.displayName] })), here.names) : new Map()), [here, real]);
  const idOf = useMemo(() => new Map([...match].map(([id, m]) => [m.key, id])), [match]);
  const copies = useMemo<Copy[]>(() => {
    if (!here) return [];
    const studio = new Map(model?.placements.map((p) => [p.k, p.s]) ?? []);
    const old = new Map(real.map((p) => [p.id, p.modelKey!]));
    return here.copies.map(({ key, t }) => {
      const id = idOf.get(key) ?? null;
      // After a Derive's update its kept mesh is still under the key it had.
      const mesh = [key, id ? old.get(id) : undefined].find((k) => k !== undefined && studio.has(k));
      return { key, id, t, shape: mesh ? `${model!.keys[studio.get(mesh)!]}#${partIdOf(mesh)}` : null };
    });
  }, [here, model, real, idOf]);

  // The kept meshes go over once, all unseen (they hide what's behind them); after that only colours do.
  const [sent, setSent] = useState<{ of: Copy[]; boxes: Map<string, Box> } | null>(null);
  useEffect(() => {
    if (!model || !copies.length || !at) return;
    let live = true;
    const studio = new Map(model.keys.map((k, s) => [k, s]));
    const placements = copies.flatMap((c) => (c.shape ? [{ s: studio.get(c.shape.slice(0, c.shape.lastIndexOf("#")))!, k: `::${c.shape.slice(c.shape.lastIndexOf("#") + 1)}`, t: c.t }] : []));
    void drawingOf({ studios: model.studios, keys: model.keys, placements }, () => ({ mask: true })).then((d) => {
      if (!live) return;
      const boxes = new Map<string, Box>();
      for (const s of d.shapes) {
        const lo = [Infinity, Infinity, Infinity];
        const hi = [-Infinity, -Infinity, -Infinity];
        s.positions.forEach((x, i) => {
          lo[i % 3] = Math.min(lo[i % 3], x);
          hi[i % 3] = Math.max(hi[i % 3], x);
        });
        boxes.set(s.id, { c: lo.map((x, i) => ((x + hi[i]) / 2) * 1000) as Box["c"], half: (Math.hypot(...hi.map((x, i) => x - lo[i])) / 2) * 1000 });
      }
      tell({ type: "draw", layer: LAYER, eid: at.split("/")[3], shapes: d.shapes, items: d.items });
      setSent({ of: copies, boxes });
    });
    return () => {
      live = false;
    };
  }, [model, copies, at, tell, shown]);

  const made = useMemo(() => new Set(real.filter((p) => p.classification !== "cots").map((p) => p.id)), [real]);
  const colorOf = useCallback((id: string | null) => (id ? (colors[id] ?? (made.has(id) ? UNNAMED : null)) : null), [colors, made]);
  useEffect(() => {
    if (!sent || sent.of !== copies || !at) return;
    const lit = active && new Set(active);
    const items = copies.flatMap((c): DrawItem[] => {
      if (!c.shape || !sent.boxes.has(c.shape)) return [];
      const color = c.id === focus ? null : colorOf(c.id);
      const quiet = lit && c.id && colors[c.id] && !lit.has(c.id);
      return [{ shape: c.shape, t: c.t, ...(color ? { color, alpha: quiet ? QUIET : STRONG } : { mask: true as const }) }];
    });
    tell({ type: "draw", layer: LAYER, eid: at.split("/")[3], shapes: [], items });
  }, [sent, copies, at, active, colors, colorOf, focus, tell]);

  // The same colours as dots in Onshape's own list, which also show the parts we have no mesh of.
  useEffect(() => {
    if (!on) return;
    tell({ type: "marks", marks: [...idOf].flatMap(([key, id]) => ((color) => (color ? [{ key, color }] : []))(colorOf(id))) });
  }, [on, idOf, colorOf, tell, shown]);

  const boxOf = useCallback(
    (id: string): { c: V3; local: V3; half: number } | null => {
      const c = copies.find((x) => x.id === id && x.shape && sent?.boxes.has(x.shape));
      const box = c && sent!.boxes.get(c.shape!)!;
      return box ? { c: middle(c.t, box.c), local: box.c, half: box.half } : null;
    },
    [copies, sent],
  );
  useEffect(() => {
    if (!on) return;
    const pins: PinMark[] = (active ?? []).flatMap((id) => {
      const box = boxOf(id);
      return box ? [{ id, key: match.get(id)!.key, world: box.c, local: box.local, text: codes(id), color: colors[id] ?? "#ffffff", ink: "#111111" }] : [];
    });
    tell({ type: "pins", pins });
  }, [on, active, boxOf, codes, colors, match, tell, shown]);

  // Back to another page: everything off the model. Before useBridge lets go of its line, which an effect would miss.
  const eid = at?.split("/")[3] ?? null;
  useLayoutEffect(
    () => () => {
      tell({ type: "marks", marks: [] });
      tell({ type: "pins", pins: [] });
      if (eid) tell({ type: "draw", layer: LAYER, eid, shapes: [], items: [] });
    },
    [tell, eid],
  );

  // What the member presses in Onshape. Its selection grows press by press, so only what's new in it counts, and
  // what we picked there ourselves doesn't.
  const before = useRef(new Set<string>());
  const mine = useRef({ keys: new Set<string>(), at: 0 });
  const heard = useEffectEvent(() => {
    const keys = [...new Set(b.items.flatMap((i) => (i.key ? [i.key] : [])))];
    const fresh = keys.filter((k) => !before.current.has(k) && !mine.current.keys.has(k));
    before.current = new Set(keys);
    if (!keys.length && performance.now() - mine.current.at > 500) mine.current.keys.clear();
    if (!fresh.length || !here) return;
    const ids = [...new Set(fresh.flatMap((k) => idOf.get(k) ?? []))];
    if (onPicked(ids, { unknown: fresh.length - ids.length, full: b.items.length >= ONCE })) void ask("select", { items: [] }).catch(() => {});
  });
  useEffect(() => {
    if (on) heard();
  }, [on, b.items]);

  // A row pressed: its part picked in Onshape, and the camera on it.
  const show = useCallback(
    async (id: string) => {
      const m = match.get(id);
      if (!m) return;
      mine.current = { keys: new Set([m.key]), at: performance.now() };
      await ask("select", { items: [{ key: m.key }] });
      const box = boxOf(id);
      if (box) await ask("look", { to: { at: box.c, half: Math.max(40, box.half * 2.2) } });
    },
    [ask, match, boxOf],
  );

  const waiting = on && !!at && !failed && (!here || model === undefined || (!!model && copies.some((c) => c.shape) && !sent));
  return {
    on,
    waiting,
    failed,
    match,
    model,
    boxOf,
    show,
    again: () => {
      setFailed(null);
      setTries((n) => n + 1);
      void readTab();
    },
    known: !!here,
    // Made parts here with no mesh of ours, or whose ids moved on since: the kept model is older than this CAD.
    behind: here && model !== undefined && !waiting ? [...match].filter(([id, m]) => made.has(id) && (!copies.some((c) => c.key === m.key && c.shape) || m.key !== real.find((p) => p.id === id)!.modelKey)).length : 0,
    // Parts of this tab OrbitParts' BOM doesn't have (borrowed systems' ones are other documents').
    extra: here ? new Set(here.copies.filter((c) => !idOf.has(c.key) && c.key.startsWith(`${at!.split("/")[0]}:`)).map((c) => c.key)).size : 0,
  };
}
