"use client";

import { useEffect, useRef, useState } from "react";
import type { CommitModels } from "@/components/versions/commitChecks";
import type { Draft } from "@/lib/versions/detect";
import type { ModelPart } from "@/lib/data/parts";
import type { RobotModel } from "@/lib/model/build";
import type { Change, Copy } from "@/lib/panel/changesDrawn";
import { partIdOf, readFile, shapeIdOf, type Kept } from "../live/overlay";
import { ownParts } from "../live/ownParts";
import type { Bridge } from "../live/useBridge";

// What there is to draw of an update: the parts as they were and as they are, in the open tab's frame.
export type Scene = { old: Copy[]; now: Copy[]; shapes: Map<string, Kept>; missing: number };
type State = { scene: Scene | null; error: string | null };

type Placed = { s: number; k: string; t: number[] };
type Files = { studios: (string | null)[]; keys: string[] };

// Kept parts as copies, with their files read into `shapes`. `keyOf`: what the part is called now.
async function keptCopies(files: Files, placed: Placed[], shapes: Map<string, Kept>, nameOf: (k: string) => string | null, keyOf: (k: string) => string = (k) => k): Promise<Copy[]> {
  const read = new Map(await Promise.all([...new Set(placed.map((p) => p.s))].map(async (s) => [s, files.studios[s] ? await readFile({ url: files.studios[s]!, key: files.keys[s] }).catch(() => null) : null] as const)));
  return placed.map((p) => {
    const mesh = read.get(p.s)?.get(partIdOf(p.k));
    const id = shapeIdOf(files.keys[p.s], partIdOf(p.k));
    if (mesh) shapes.set(id, mesh);
    return { key: keyOf(p.k), name: nameOf(p.k), t: p.t, shape: mesh ? id : null };
  });
}
const missingIn = (list: Copy[]) => new Set(list.filter((c) => !c.shape).map((c) => c.key)).size;

// Update CAD / Basepart: the check's own files, both as the model is and as the check found it.
export function useCadScene(models: CommitModels | undefined, changes: Change[]): State {
  const [state, setState] = useState<State>({ scene: null, error: null });
  const latest = useRef(changes);
  useEffect(() => {
    if (!models) return;
    let live = true;
    const of = new Set(latest.current.map((c) => c.key));
    const shapes = new Map<string, Kept>();
    const name = (k: string) => models.names[k] ?? null;
    Promise.all([
      keptCopies(models, models.old.filter((p) => of.has(p.k)), shapes, name),
      keptCopies(models, models.now, shapes, name),
    ])
      .then(([old, now]) => live && setState({ scene: { old, now, shapes, missing: missingIn([...old, ...now]) }, error: null }))
      .catch((e: Error) => live && setState({ scene: null, error: e.message }));
    return () => {
      live = false;
    };
  }, [models]);
  return state;
}

// A part's 3D model key from a BOM change's ("document:tab:part:name").
export const modelKeyOf = (key: string) => key.split(":").slice(0, 3).join(":");

// Update BOM: the parts as they are in the open tab, the changed ones' shapes read from Onshape by the member's own page
// (none of the team's calls), and as the BOM's own 3D model had them.
export function useBomScene(b: Bridge, eid: string, robotId: string, systemId: string, draft: Draft): State {
  const { ask, place } = b;
  const [state, setState] = useState<State>({ scene: null, error: null });
  const here = place && place.eid === eid ? `${place.did}/${place.wvm}/${place.wvmid}/${place.eid}` : null;
  const at = useRef({ place, draft });
  useEffect(() => {
    at.current = { place, draft };
  });
  useEffect(() => {
    if (!here) return;
    let live = true;
    void (async () => {
      const { place, draft } = at.current;
      const res = await fetch(`/api/robots/${robotId}/model?model=bom&system=${systemId}&parts=1`);
      const sent = res.ok ? ((await res.json()) as { model: RobotModel | null; parts?: ModelPart[] }) : null;
      const model = sent?.model ?? null;
      // A part linked to another Onshape part since is under its old key in the BOM's model.
      const byId = new Map((sent?.parts ?? []).map((p) => [p.id, p.key]));
      const renamed = new Map(draft.changes.flatMap((c) => (c.partId && byId.has(c.partId) ? [[byId.get(c.partId)!, modelKeyOf(c.key)] as const] : [])));
      const changed = new Set(draft.changes.filter((c) => c.geometry || c.change === "added").map((c) => modelKeyOf(c.key)));
      const shapes = new Map<string, Kept>();
      const old = model ? await keptCopies(model, model.placements.filter((p) => renamed.has(p.k)), shapes, () => null, (k) => renamed.get(k)!) : [];
      await ownParts(ask, place!, [model], new Map(), (own) => {
        if (!live) return;
        const now = own.parts.map((p): Copy => ({ key: p.key, name: p.name, t: p.t, shape: p.shape, ...(p.path ? { path: p.path } : {}) }));
        setState({ scene: { old, now, shapes: new Map([...shapes, ...own.shapes]), missing: own.missing + missingIn(old) }, error: null });
      }, changed);
    })().catch((e: unknown) => live && setState({ scene: null, error: e instanceof Error ? e.message : "The model couldn't be read." }));
    return () => {
      live = false;
    };
  }, [here, ask, robotId, systemId, draft.id]);
  return state;
}
