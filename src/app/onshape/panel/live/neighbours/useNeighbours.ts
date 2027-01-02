"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Neighbour, NeighbourData } from "@/lib/data/neighbours";
import type { DrawItem, DrawShape, Place } from "@/lib/panel/bridge";
import type { Live } from "@/lib/panel/live";
import { byPaint } from "@/lib/model/mesh";
import { boxOf, frameOf, multiply, type Box } from "@/lib/panel/near";
import { drawingOf, Layer, type FileAt } from "../overlay";
import { ownParts, shapeFrom, type OwnParts } from "../ownParts";
import type { Bridge } from "../useBridge";

// The robot's other systems drawn round the open one, as OrbitParts' 3D model has them (the last Update CAD of each).

// Each part in its own CAD colour (Harel, 2027-01-01), as the CAD page shows it; a part with none is that page's grey.
const PLAIN = "#9aa1ad"; // viewer/paint.ts, which would bring three.js along
const hex = (c: number[]) => `#${c.map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`;
export type System = Neighbour & { id: string };
export type Placed = FileAt & { k: string; partId: string; t: number[]; box: Box; system: System }; // in the robot's frame
// `faces`: a part's faces painted another colour, drawn as a shape of their own beside the rest of it.
type Loaded = { items: { shape: string; t: number[]; part: Placed; color: string; opacity: number; triangles: number; faces?: boolean }[]; failed: number };

// What a member chose, per robot, on this computer.
export type Choice = { on: string[] | null; strength: number; solid: number; shown: boolean }; // `on` null: all of them. `solid`: how strong real ones are drawn
const KEY = "orbit-neighbours";
const FIRST: Choice = { on: null, strength: 0.45, solid: 1, shown: false };
const readChoices = (): Record<string, Choice> => {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Choice>) ?? {};
  } catch {
    return {};
  }
};
export function useChoice(robotId: string | null): [Choice, (c: Partial<Choice>) => void] {
  const [all, setAll] = useState<Record<string, Choice>>(() => (typeof localStorage === "undefined" ? {} : readChoices()));
  const mine = { ...FIRST, ...(robotId ? all[robotId] : null) };
  const change = (c: Partial<Choice>) => {
    if (!robotId) return;
    const next = { ...readChoices(), ...all, [robotId]: { ...mine, ...c } };
    setAll(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Private window or full: it only lasts until the page is closed.
    }
  };
  return [mine, change];
}

// Onshape's view turns at about 35 pictures a second with this many triangles over it, and hardly at twice as many
// (measured on a laptop's own graphics, 2027-01-01). Past it, screws and the like aren't drawn; they're still measured.
const MANY = 1_400_000;
const SMALL_MM = 30;
const isSmall = (b: Box) => Math.hypot(...[0, 1, 2].map((r) => b.max[r] - b.min[r])) < SMALL_MM;

const DATA_MS = 10 * 60_000; // somebody may have updated a system's CAD since
const LOOK_MS = 30_000; // how often to ask whether the open document changed
const STUDIO_MS = 120_000; // a Part Studio's shapes take a few seconds: not each time

// The data, read while `on` and again every ten minutes.
function useData(robotId: string | null, basepart: string | null, on: boolean) {
  const [got, setGot] = useState<{ of: string; data: NeighbourData | null; error: string | null } | null>(null);
  const [turn, setTurn] = useState(0);
  const of = robotId && on ? `robot=${robotId}${basepart ? `&basepart=${basepart}` : ""}` : null;
  useEffect(() => {
    if (!of) return;
    const t = setInterval(() => document.visibilityState === "visible" && setTurn((n) => n + 1), DATA_MS);
    return () => clearInterval(t);
  }, [of]);
  useEffect(() => {
    if (!of) return;
    let live = true;
    fetch(`/api/panel/neighbours?${of}`)
      .then(async (r) => {
        const data = (await r.json().catch(() => null)) as (NeighbourData & { error?: string }) | null;
        if (!r.ok || !data) throw new Error(data?.error ?? `The other systems couldn't be read (${r.status}).`);
        // The same model: what's drawn stays.
        if (live) setGot((g) => (g?.of === of && g.data?.model?.builtAt === data.model?.builtAt ? g : { of, data, error: null }));
      })
      .catch((e: Error) => live && setGot((g) => (g?.of === of && g.data ? g : { of, data: null, error: e.message })));
    return () => {
      live = false;
    };
  }, [of, turn]);
  return { data: got && got.of === of ? got.data : null, error: got && got.of === of ? got.error : null };
}

const tabOf = (p: Place) => `${p.did}/${p.wvm}/${p.wvmid}/${p.eid}`;

// The open tab's own parts, read again when its document changes.
function useOwn(b: Bridge, place: Place | null, data: NeighbourData | null, on: boolean) {
  const { ask } = b;
  const [own, setOwn] = useState<{ tab: string; own: OwnParts } | null>(null);
  const [error, setError] = useState<{ tab: string; text: string } | null>(null);
  const tab = on && data && place ? tabOf(place) : null;
  const latest = useRef<{ tab: string; own: OwnParts } | null>(null);
  const at = useRef(place);
  useEffect(() => {
    at.current = place;
  });
  useEffect(() => {
    if (!tab) return;
    const here = at.current!;
    let live = true;
    let busy = false;
    let state: string | null = null; // the document's microversion at the last reading
    let readAt = 0;
    const stateNow = async () => (here.wvm === "w" ? ((await ask("call", { method: "GET", path: `/documents/d/${here.did}/w/${here.wvmid}/currentmicroversion` })) as { microversion: string }).microversion : "fixed");
    const read = async () => {
      if (busy || !live || (state !== null && document.visibilityState !== "visible")) return;
      busy = true;
      try {
        const now = await stateNow();
        if (now !== state && (here.kind === "assembly" || Date.now() - readAt > STUDIO_MS)) {
          const had = latest.current?.tab === tab ? latest.current.own.shapes : new Map();
          await ownParts(ask, here, [data!.model, data!.basepart], had, (o) => {
            if (!live) return;
            latest.current = { tab, own: o };
            setOwn(latest.current);
          });
          state = now;
          readAt = Date.now();
          if (live) setError(null);
        }
      } catch (e) {
        if (live) setError({ tab, text: e instanceof Error ? e.message : "This tab's parts couldn't be read." });
      }
      busy = false;
    };
    void read();
    const t = setInterval(read, LOOK_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [tab, data, ask]);
  return { own: own && own.tab === tab ? own.own : null, error: error && error.tab === tab ? error.text : null };
}

// `solid`: Onshape has them in as real geometry now, so nothing is drawn over them.
export function useNeighbours(b: Bridge, live: Live | null, open: boolean, solid = false) {
  const { place, tell } = b;
  const link = live?.link ?? null;
  const robotId = live?.robot?.id ?? null;
  const wholeRobot = link?.model === "final" && !link.systemId;
  const can = b.bridge >= 2 && !!robotId && !wholeRobot && !!place && place.kind !== "other";
  const [choice, change] = useChoice(robotId);
  const active = can && (open || choice.shown);
  const { data, error } = useData(robotId, link?.model === "basepart" ? (link.systemId ?? "robot") : null, active);
  const { own, error: ownError } = useOwn(b, place, data, active);

  // Where the robot stands in this tab: a system's own assembly and its Basepart are drawn in the robot's own frame.
  const frame = useMemo(() => {
    if (link) return { at: null as number[] | null, groups: [] as number[], lost: false };
    if (!own || !data?.model) return null;
    const f = frameOf(own.parts.map((p) => ({ k: p.key, t: p.t })), data.model.placements);
    return f ? { ...f, lost: false } : { at: null, groups: [], lost: true };
  }, [link, own, data]);

  const systems = useMemo<System[]>(() => {
    if (!data || !frame) return [];
    const mine = (n: Neighbour) => (link ? !!link.systemId && n.ids.includes(link.systemId) : frame.groups.includes(n.g));
    return data.systems.map((n) => ({ ...n, id: n.ids.join() || n.name })).filter((n) => !mine(n));
  }, [data, frame, link]);
  const on = useMemo(() => new Set(!choice.shown ? [] : (choice.on ?? systems.map((s) => s.id))), [choice, systems]);

  // Each ticked system's parts, read once. Its shapes wait in `ready` until they're sent, then only Onshape's page has them.
  const [layer] = useState(() => new Layer(tell, "neighbours"));
  const ready = useRef(new Map<string, DrawShape>());
  const [loaded, setLoaded] = useState<{ of: NeighbourData | null; by: Map<string, Loaded> }>({ of: null, by: new Map() });
  const reading = useRef(new Set<string>());
  const by = loaded.of === data ? loaded.by : null;
  const [again, setAgain] = useState(0);
  const drawn = useMemo(() => systems.flatMap((s) => (on.has(s.id) ? (by?.get(s.id)?.items ?? []) : [])), [systems, on, by]);
  const parts = useMemo(() => drawn.filter((d) => !d.faces), [drawn]);
  const light = useMemo(() => drawn.reduce((n, d) => n + d.triangles, 0) > MANY, [drawn]);
  useEffect(() => {
    if (!data?.model || !active || solid) return;
    const model = data.model;
    for (const s of systems) {
      const word = `${model.builtAt} ${s.id}`;
      const had = by?.get(s.id);
      // Turned off and on again: its shapes were let go, so they're read once more (from this computer).
      const there = had?.items.every((i) => layer.has(i.shape) || ready.current.has(i.shape) || (light && isSmall(i.part.box)));
      if (!on.has(s.id) || there || reading.current.has(word)) continue;
      reading.current.add(word);
      void drawingOf({ ...model, placements: model.placements.filter((p) => p.g === s.g) }, () => ({ mask: true }))
        .then(({ shapes: whole, looks, paints, failed }) => {
          const shape = new Map(whole.map((x) => [x.id, x]));
          const painted = new Map<string, { shape: string; color: string; triangles: number }[]>();
          const shapes = whole.flatMap((x) => {
            const cut = paints.has(x.id) ? byPaint({ positions: x.positions, indices: x.index, paint: paints.get(x.id) }) : null;
            if (!cut) return [x];
            const faces = cut.painted.map((f, i): DrawShape => ({ id: `${x.id}~${i}`, positions: f.positions, index: f.indices }));
            painted.set(x.id, faces.map((f, i) => ({ shape: f.id, color: hex(cut.painted[i].color), triangles: f.index.length / 3 })));
            return [{ ...x, index: cut.own }, ...faces];
          });
          for (const x of shapes) if (!shape.has(x.id) || painted.has(x.id)) shape.set(x.id, x);
          const items: Loaded["items"] = model.placements.flatMap((p) => {
            const partId = p.k.slice(p.k.lastIndexOf(":") + 1);
            const id = `${model.keys[p.s]}#${partId}`;
            const mesh = p.g === s.g ? shape.get(id) : undefined;
            if (!mesh) return [];
            const part: Placed = { url: model.studios[p.s]!, key: model.keys[p.s], k: p.k, partId, t: p.t, box: boxOf(mesh.positions, p.t), system: s };
            const opacity = looks.get(id)?.opacity ?? 1;
            return [
              { shape: id, t: p.t, part, color: looks.has(id) ? hex(looks.get(id)!.color) : PLAIN, opacity, triangles: mesh.index.length / 3 },
              ...(painted.get(id) ?? []).map((f) => ({ ...f, t: p.t, part, opacity, faces: true })),
            ];
          });
          for (const x of shapes) ready.current.set(x.id, x);
          const one: Loaded = { items, failed };
          setLoaded((l) => ({ of: data, by: new Map(l.of === data ? l.by : []).set(s.id, one) }));
        })
        .finally(() => {
          reading.current.delete(word);
          setAgain((n) => n + 1); // one turned off and on while it was read
        });
    }
  }, [data, active, solid, systems, on, by, layer, again, light]);

  // Draw: the ticked systems see-through, this tab's own parts unseen in front of them.
  const eid = place?.eid ?? null;
  const at = frame?.at ?? null;
  const lost = !!frame?.lost;
  useEffect(() => {
    if (!active || solid || !eid || !frame || lost || !drawn.length) return layer.clear();
    const items: DrawItem[] = drawn.filter((d) => !light || !isSmall(d.part.box)).map((d) => ({ shape: d.shape, t: at ? multiply(at, d.t) : d.t, color: d.color, alpha: choice.strength * d.opacity, behind: choice.strength * d.opacity * 0.15 }));
    for (const p of own?.parts ?? []) items.push({ shape: p.shape, t: p.t, mask: true });
    const mine = own && shapeFrom(own);
    const id = requestAnimationFrame(() => {
      layer.draw(eid, items, (x) => ready.current.get(x) ?? mine?.(x));
      for (const x of ready.current.keys()) if (layer.has(x)) ready.current.delete(x);
    });
    return () => cancelAnimationFrame(id);
  }, [active, solid, eid, frame, lost, at, drawn, own, choice.strength, layer, light]);

  const counts = useMemo(() => new Map(systems.map((s) => [s.id, data?.model?.placements.filter((p) => p.g === s.g).length ?? 0])), [systems, data]);
  const waiting = solid ? 0 : systems.filter((s) => on.has(s.id) && !by?.has(s.id)).length;
  return {
    can,
    choice,
    change,
    systems,
    on,
    own,
    at,
    placed: !!frame && !frame.lost,
    counts, // parts in each
    lost,
    drawn: parts, // each part once
    names: data?.names ?? {},
    // What's going on, in the order it happens.
    state: !active ? null : (error ?? ownError) ? { bad: true, text: (error ?? ownError)! } : !data ? { bad: false, text: "Reading the robot's systems…" } : !frame ? { bad: false, text: "Finding this tab's place in the robot…" } : waiting ? { bad: false, text: `Loading ${waiting === 1 ? "1 system" : `${waiting} systems`}…` } : null,
    noModel: !!data && !data.model,
    failed: [...(by?.values() ?? [])].reduce((n, l) => n + l.failed, 0),
    light,
  };
}
