"use client";

import type { RobotModel } from "@/lib/model/build";
import type { PartFrom, Place } from "@/lib/panel/bridge";
import { boxOf, IDENTITY, joined, lookAt, type Box } from "@/lib/panel/near";
import { copyOf, fromOnshape, partIdOf, readFile, shapeIdOf, studioPath, type Kept } from "./overlay";
import type { Ask } from "./useBridge";

// The open tab's own parts with their shapes, where they are now: what hides the things we draw behind them, and a part
// to measure from or look at. A shape comes from our kept meshes when they have the part, else from Onshape.
export type OwnPart = { key: string; name: string; path: string[] | null; t: number[]; shape: string; from: PartFrom };
export type OwnParts = { parts: OwnPart[]; shapes: Map<string, Kept>; missing: number }; // `missing`: parts with no shape yet
type Model = Pick<RobotModel, "studios" | "keys" | "placements">;

const STUDIOS_MAX = 24; // asked of Onshape at most, a few seconds each

// The open tab's parts and their places; no shapes yet.
export async function partsHere(ask: Ask, place: Place): Promise<Omit<OwnPart, "shape">[]> {
  if (place.kind === "assembly") return (await ask("copies", {})).map((c) => ({ key: c.key, name: c.name, path: c.path, t: c.t, from: c.from }));
  return (await ask("parts")).map((p) => ({ key: `${place.did}:${place.eid}:${p.partId}`, name: p.name, path: null, t: IDENTITY, from: { did: place.did, wvm: place.wvm, wvmid: place.wvmid, eid: place.eid, partId: p.partId, configuration: "" } }));
}

// `on` is called with what our own files have, and again once Onshape sent the rest. `had`: shapes read before.
// `changed`: parts whose kept shape is out of date, asked of Onshape.
export async function ownParts(ask: Ask, place: Place, models: (Model | null)[], had: Map<string, Kept>, on: (own: OwnParts) => void, changed?: ReadonlySet<string>): Promise<void> {
  const here = await partsHere(ask, place);
  const shapes = new Map<string, Kept>();
  const shapeOf = new Map<string, string>(); // part key + configuration → shape
  const wordOf = (p: { key: string; from: PartFrom }) => `${p.key}|${p.from.configuration}`;
  // A Part Studio is asked whole: its parts change under the member's hands, and it's one question.
  if (place.kind === "assembly") {
    const files = new Map<string, { url: string; parts: Set<string> }>();
    const at = new Map<string, { file: string; url: string }>();
    for (const m of models) if (m) for (const p of m.placements) if (m.studios[p.s] && !at.has(p.k)) at.set(p.k, { file: m.keys[p.s], url: m.studios[p.s]! });
    for (const p of here) {
      const f = changed?.has(p.key) ? undefined : at.get(p.key);
      if (!f) continue;
      files.set(f.file, { url: f.url, parts: (files.get(f.file)?.parts ?? new Set()).add(p.key) });
    }
    await Promise.all(
      [...files].map(async ([file, { url, parts }]) => {
        const read = await readFile({ url, key: file }).catch(() => null);
        for (const key of parts) {
          const k = read?.get(partIdOf(key));
          if (!k) continue;
          shapes.set(shapeIdOf(file, partIdOf(key)), k);
          for (const p of here) if (p.key === key) shapeOf.set(wordOf(p), shapeIdOf(file, partIdOf(key)));
        }
      }),
    );
  }
  const say = () => on({ parts: here.flatMap((p) => (shapeOf.has(wordOf(p)) ? [{ ...p, shape: shapeOf.get(wordOf(p))! }] : [])), shapes: new Map(shapes), missing: new Set(here.filter((p) => !shapeOf.has(wordOf(p))).map(wordOf)).size });
  const rest = new Map<string, Omit<OwnPart, "shape">[]>();
  for (const p of here) {
    if (shapeOf.has(wordOf(p))) continue;
    const studio = `onshape:${studioPath(p.from)}|${p.from.configuration}`;
    const id = shapeIdOf(studio, p.from.partId);
    // One at a fixed state is the same each time.
    const before = p.from.wvm !== "w" ? had.get(id) : undefined;
    if (before) {
      shapes.set(id, before);
      shapeOf.set(wordOf(p), id);
    } else rest.set(studio, [...(rest.get(studio) ?? []), p]);
  }
  if (shapes.size) say();
  if (!rest.size) return;
  const todo = [...rest].slice(0, STUDIOS_MAX);
  const turn = async () => {
    for (let next = todo.shift(); next; next = todo.shift()) {
      const [studio, parts] = next;
      const ids = [...new Set(parts.map((p) => p.from.partId))];
      const read = await fromOnshape(ask, parts[0].from, place.kind === "assembly" ? ids : undefined).catch(() => null);
      // The open workspace's shapes get a name of their own each time, as they may have changed.
      const name = parts[0].from.wvm === "w" ? `${studio}|${Date.now()}` : studio;
      for (const p of parts) {
        const k = read?.get(p.from.partId);
        if (!k) continue;
        shapes.set(shapeIdOf(name, p.from.partId), k);
        shapeOf.set(wordOf(p), shapeIdOf(name, p.from.partId));
      }
    }
  };
  await Promise.all([turn(), turn(), turn()]);
  say();
}

export const shapeFrom = (own: OwnParts) => (id: string) => {
  const k = own.shapes.get(id);
  return k ? copyOf(id, k) : null;
};

// Where a part is in the open tab, for the bridge's `look`: the very copy at `path`, or all copies of `key`. Our kept
// mesh of it when `model` has it, else asked of Onshape (a second or two). Null when it isn't in the tab.
export async function placeOfPart(ask: Ask, place: Place, part: { key: string; path?: string[] | null }, model?: Model | null): Promise<{ at: [number, number, number]; half: number; box: Box } | null> {
  const copies = (await partsHere(ask, place)).filter((p) => p.key === part.key && (!part.path || !p.path || p.path.join() === part.path.join()));
  if (!copies.length) return null;
  const p = model?.placements.find((x) => x.k === part.key && model.studios[x.s]);
  const kept = p && (await readFile({ url: model!.studios[p.s]!, key: model!.keys[p.s] }).catch(() => null))?.get(partIdOf(part.key));
  const mesh = kept || (await fromOnshape(ask, copies[0].from, [copies[0].from.partId])).get(copies[0].from.partId);
  const box = mesh && joined(copies.map((c) => boxOf(mesh.positions, c.t)));
  return box ? { ...lookAt(box), box } : null;
}
