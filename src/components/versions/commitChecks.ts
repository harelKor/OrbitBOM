// The Commit window's warnings (Harel, 2026-12-31): new interferences and the weight change, worked
// out in the CAD member's browser from the stored Part Studio files of the model as it is and as the
// check found it, with the Design check's maths (src/lib/check/). Nothing heavy on the server and no
// Onshape calls; the files the 3D views already drew come from the browser's cache.
import type * as THREE from "three";
import type { ModelKind } from "@/db/schema";
import { findClashes, type ClashInstance } from "@/lib/check/clash";
import { newClashes, touchedKeys, weightChange, type PlacedVolume, type WeightChange } from "@/lib/check/commit";
import { pairKey, type Clash } from "@/lib/check/types";
import { meshVolume, type PartFacts } from "@/lib/check/weight";
import { shifted, type Shift } from "@/lib/versions/moves";
import { loadStudioShapes, matrixOf, partIdOf } from "./studioShapes";

// `m`: the part's id in its file, when Onshape gave it another since.
type Placed = { s: number; k: string; t: number[]; m?: string };
export type CommitModels = { studios: (string | null)[]; keys: string[]; old: Placed[]; now: Placed[]; names: Record<string, string>; facts: Record<string, PartFacts>; ignored: string[]; shifts?: Record<string, Shift> };
export type CommitChecks = { clashes: Clash[]; weight: WeightChange; models: CommitModels };
export type CommitCheckRun = { state: "working"; step: string; models?: CommitModels /* once their files are read */ } | ({ state: "done" } & CommitChecks) | { state: "error"; error: string };

// A pause that lets the window draw and take taps (as the Design check's runCheck.ts: a
// MessageChannel, which a hidden tab doesn't slow to one a second).
function pauser() {
  let last = performance.now();
  const channel = new MessageChannel();
  const waiting: (() => void)[] = [];
  channel.port1.onmessage = () => waiting.shift()?.();
  return async () => {
    if (performance.now() - last < 25) return;
    await new Promise<void>((r) => {
      waiting.push(r);
      channel.port2.postMessage(0);
    });
    last = performance.now();
  };
}

export function runCommitChecks(
  robotId: string,
  check: { kind: ModelKind; owner: string; draftId: string },
  changed: string[], // the parts the check lists (not the removed ones)
  together: boolean, // everything else moved as one
  onStep: (run: CommitCheckRun) => void,
): () => void {
  let stopped = false;
  let stopLoad = () => {};
  let models: CommitModels | undefined;
  const step = (s: string) => !stopped && onStep({ state: "working", step: s, models });
  void (async () => {
    step("Reading the model…");
    const res = await fetch(`/api/robots/${robotId}/cad-preview/whole?${new URLSearchParams({ kind: check.kind, owner: check.owner, draft: check.draftId })}`);
    const sent = (await res.json().catch(() => ({ error: `The check couldn't load (${res.status}).` }))) as CommitModels & { error?: string };
    if (stopped) return;
    if (!res.ok || sent.error) return onStep({ state: "error", error: sent.error ?? `The check couldn't load (${res.status}).` });

    const used = new Set([...sent.old, ...sent.now].map((p) => p.s));
    const files = [...used].flatMap((s) => (sent.studios[s] ? [{ s, url: sent.studios[s]!, key: sent.keys[s] ?? null }] : []));
    const load = loadStudioShapes(files, (done, total) => step(`Loading parts ${done}/${total}…`));
    stopLoad = load.stop;
    const shapes = await load.done;
    if (stopped) return;

    // A Part Studio file the check didn't export again holds parts whose shape it found the same: they
    // are drawn and checked from the file the model has, moved by as much as they moved inside their
    // Part Studio (a turn in there isn't known, only how far the part's middle went).
    const has = (p: Placed) => !!shapes.get(p.s)?.has(partIdOf(p.k, p.m));
    const kept = new Map(sent.old.filter(has).map((p) => [p.k, p]));
    models = { ...sent, now: sent.now.map((p) => (has(p) || !kept.has(p.k) ? p : { ...p, s: kept.get(p.k)!.s, m: kept.get(p.k)!.m, t: shifted(p.t, sent.shifts?.[p.k]) })) };
    const both = models;
    // A part's mesh on its side, else the other side's.
    const own = (list: Placed[]) => {
      const m = new Map<string, THREE.BufferGeometry>();
      for (const p of list) {
        const g = shapes.get(p.s)?.get(partIdOf(p.k, p.m));
        if (g && !m.has(p.k)) m.set(p.k, g);
      }
      return m;
    };
    const [oldGeo, nowGeo] = [own(both.old), own(both.now)];
    const geometry = (side: "old" | "now", p: Placed) => shapes.get(p.s)?.get(partIdOf(p.k, p.m)) ?? (side === "now" ? oldGeo : nowGeo).get(p.k) ?? null;

    step("Weighing…");
    const pause = pauser();
    const volume = new Map<THREE.BufferGeometry, number>();
    const volumes = async (side: "old" | "now", list: Placed[]) => {
      const out: PlacedVolume[] = [];
      for (const p of list) {
        const g = geometry(side, p);
        if (!g) continue;
        let v = volume.get(g);
        if (v === undefined) {
          v = meshVolume(g.attributes.position.array, g.index!.array) * 1e6;
          volume.set(g, v);
          await pause();
        }
        out.push({ key: p.k, cm3: v });
      }
      return out;
    };
    const weight = weightChange(await volumes("old", both.old), await volumes("now", both.now), both.names, both.facts);
    if (stopped) return;

    // The overlaps of the new model with a touched part in them, then the same pairs in the old one.
    const touched = touchedKeys(both.old, both.now, changed, together);
    const instances = (side: "old" | "now", list: Placed[], keep: (k: string) => boolean): ClashInstance[] =>
      list.flatMap((p) => {
        const g = keep(p.k) ? geometry(side, p) : null;
        return g ? [{ key: p.k, name: both.names[p.k] ?? "Unnamed part", geometry: g, matrix: matrixOf(p.t) }] : [];
      });
    const progress = (what: string) => (done: number, total: number) => step(`${what} ${done}/${total}…`);
    const now = await findClashes(instances("now", both.now, () => true), { only: (a, b) => touched.has(a.key) || touched.has(b.key), pause, progress: progress("Looking for interference") });
    if (stopped) return;
    const ignored = new Set(both.ignored);
    const asked = new Set(newClashes(now, [], touched, ignored).map((c) => pairKey(c.a, c.b)));
    const inPair = new Set(now.filter((c) => asked.has(pairKey(c.a, c.b))).flatMap((c) => [c.a, c.b]));
    const before = asked.size ? await findClashes(instances("old", both.old, (k) => inPair.has(k)), { only: (a, b) => asked.has(pairKey(a.key, b.key)), pause }) : [];
    if (stopped) return;
    onStep({ state: "done", clashes: newClashes(now, before, touched, ignored), weight, models: both });
  })().catch((e: unknown) => !stopped && onStep({ state: "error", error: e instanceof Error ? e.message : "The checks couldn't run." }));
  return () => {
    stopped = true;
    stopLoad();
  };
}
