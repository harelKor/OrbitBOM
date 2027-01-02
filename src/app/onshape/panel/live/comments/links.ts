"use client";

import type { TessellatedEdges } from "@/lib/drawing/brep";
import type { CopyAt, PartFrom, Pick as ToPick, Picked, Place } from "@/lib/panel/bridge";
import { EDGES, entitiesOf, entityOf, isHole, numberOf, readShape, sigFor, sizeText, TESS, type Entity, type PartShape } from "@/lib/panel/anchors";
import { cameraFor, toLocal, toWorld, type Live, type LiveComment } from "@/lib/panel/live";
import type { V3 } from "@/lib/model/topology";
import type { Anchor, AnchorSig } from "@/lib/reviews/anchor";
import type { Bridge } from "../useBridge";

// What a comment is linked to, between Onshape's ids and the CAD page's looks (lib/panel/anchors.ts). The part is read
// through the member's own Onshape page: none of the team's yearly calls.

// A part read a moment ago. One of a version never changes; the workspace's may with every edit.
const kept = new Map<string, { at: number; shape: Promise<PartShape> }>();
const FRESH_MS = 15_000;
const KEEP = 12;

function readPart({ ask }: Bridge, f: PartFrom, corners: boolean): Promise<PartShape> {
  const base = `/partstudios/d/${f.did}/${f.wvm}/${f.wvmid}/e/${f.eid}`;
  const tail = `&${new URLSearchParams({ partId: f.partId, ...(f.configuration && { configuration: f.configuration }) })}`;
  const key = `${base} ${tail} ${corners}`;
  const had = kept.get(key);
  if (had && (f.wvm !== "w" || Date.now() - had.at < FRESH_MS)) return had.shape;
  const get = (path: string) => ask("call", { method: "GET", path: `${base}/${path}` });
  const shape = Promise.all([get(`tessellatedfaces?${TESS}${tail}`), get(`tessellatededges?${EDGES}${tail}`), corners ? get(`bodydetails?${new URLSearchParams({ partIds: f.partId, ...(f.configuration && { configuration: f.configuration }) })}`) : null]).then(([faces, edges, details]) => {
    const s = readShape(faces, edges as TessellatedEdges, details);
    if (!s) throw new Error("Onshape sent no shape for this part.");
    return s;
  });
  kept.set(key, { at: Date.now(), shape });
  shape.catch(() => kept.delete(key));
  for (const old of [...kept.keys()].slice(0, Math.max(0, kept.size - KEEP))) kept.delete(old);
  return shape;
}

// Where a part of the open tab comes from: the tab itself, or what the assembly holds.
function fromOf(place: Place, copies: CopyAt[], key: string): PartFrom | null {
  const [did, eid, ...partId] = key.split(":");
  if (place.kind === "partstudio") return place.did === did && place.eid === eid ? { did, wvm: place.wvm, wvmid: place.wvmid, eid, partId: partId.join(":"), configuration: "" } : null;
  return copies.find((c) => c.key === key)?.from ?? null;
}
const copiesOf = (b: Bridge) => (b.place?.kind === "assembly" ? b.ask("copies", {}) : Promise.resolve<CopyAt[]>([]));

// This tab is the very assembly the 3D model is of: its points and views are the CAD page's own.
export const sameFrame = (live: Live | null, place: Place | null, model?: LiveComment["model"]) => !!live?.link && place?.kind === "assembly" && (!model || live.link.model === model);

export const entityOfPick = (p: Picked): Entity | null => (p.entity && (p.kind === "face" || p.kind === "edge" || p.kind === "vertex") ? p.kind : null);
export const canLink = (p: Picked) => !!p.key;
export const idOfPick = (p: Picked) => [p.key, p.path?.join("/") ?? "", p.entity ?? p.kind].join(" ");

export type Linked = { sig: AnchorSig; text: string; at: V3 | null }; // `at`: in the linked assembly, mm

// A picked face, edge or corner as a comment keeps it. Null: OrbitParts' mesh doesn't show it.
export async function linkOf(b: Bridge, live: Live, p: Picked): Promise<Linked | null> {
  const kind = entityOfPick(p);
  if (!kind || !p.key || !b.place) return null;
  const copies = p.from && !sameFrame(live, b.place) ? [] : await copiesOf(b);
  const from = p.from ?? fromOf(b.place, copies, p.key);
  if (!from) return null;
  const s = await readPart(b, from, false);
  const sig = sigFor(s, kind, p.entity!, p.local);
  if (!sig) return null;
  const k = kind === "vertex" ? "point" : kind;
  const copy = sameFrame(live, b.place) ? (copies.find((c) => c.path.join("/") === p.path?.join("/")) ?? null) : null;
  return { sig, text: sizeText(sig, k, isHole(s, k, numberOf(s, kind, p.entity!, p.local))), at: copy ? toWorld(copy.t, sig.c) : null };
}

// What a kept link is here now.
export type Here = { anchor: Anchor; text: string; state: "here" | "gone" | "elsewhere" | "failed"; moved: number; picks: ToPick[]; at: V3 | null; half: number };

const far = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// How much to show around it, mm: a small hole with what's near it, a long edge whole.
const roomFor = (sig: AnchorSig) => Math.min(400, Math.max(35, (sig.r ?? 0) * 5, sig.k === "line" ? (sig.s ?? 0) * 0.8 : sig.k === "plane" ? Math.sqrt(sig.s ?? 0) * 0.9 : 0));

export async function findHere(b: Bridge, anchors: Anchor[]): Promise<Here[]> {
  const place = b.place;
  if (!place || b.bridge < 2) return [];
  const copies = await copiesOf(b);
  return Promise.all(
    anchors.map(async (anchor): Promise<Here> => {
      const none = { anchor, text: sizeText(anchor.sig, anchor.kind), moved: 0, picks: [], at: null, half: roomFor(anchor.sig) };
      const from = fromOf(place, copies, anchor.key);
      if (!from) return { ...none, state: "elsewhere" };
      const s = await readPart(b, from, anchor.kind === "point").catch(() => null);
      if (!s) return { ...none, state: "failed" };
      const now = entitiesOf(s, anchor);
      if (!now) return { ...none, state: "gone" };
      // The copy it was written on: the one that has it nearest to where it was.
      const mine = copies.filter((c) => c.key === anchor.key).sort((x, y) => far(toWorld(x.t, now.sig.c), anchor.at) - far(toWorld(y.t, now.sig.c), anchor.at))[0];
      return {
        anchor,
        text: sizeText(now.sig, anchor.kind, isHole(s, anchor.kind, now.n)),
        state: "here",
        moved: now.moved,
        picks: now.ids.map((entity) => ({ key: anchor.key, entity, kind: entityOf(anchor.kind), ...(mine && { path: mine.path }) })),
        at: mine ? toWorld(mine.t, now.sig.c) : now.sig.c,
        half: roomFor(now.sig),
      };
    }),
  );
}

// A comment's part and its point, when it's linked to no face or edge.
async function partHere(b: Bridge, live: Live | null, c: Spot): Promise<{ picks: ToPick[]; at: V3 | null } | null> {
  if (!c.partKey || !b.place) return null;
  const copies = await copiesOf(b);
  const from = fromOf(b.place, copies, c.partKey);
  if (!from) return null;
  const mine = copies.filter((x) => x.key === c.partKey);
  const world = sameFrame(live, b.place, c.model) ? c.world : null;
  // With its point known, the copy whose own frame has it closest to its origin is the one it sits on.
  const near = world ? [...mine].sort((x, y) => Math.hypot(...toLocal(x.t, world)) - Math.hypot(...toLocal(y.t, world)))[0] : mine[0];
  return { picks: [near ? { key: c.partKey, path: near.path } : { key: c.partKey }], at: world ?? (c.local ? (near ? toWorld(near.t, c.local) : c.local) : null) };
}

export type Spot = Pick<LiveComment, "partKey" | "model" | "anchors" | "pose" | "world" | "local">;

// To a comment: the view it was written in, where this tab is that model, else in on its place from where the member
// looks now; what it's linked to is picked. With `stay` the camera isn't moved. Gives what its links are now.
export async function goTo(b: Bridge, live: Live | null, c: Spot, stay = false): Promise<Here[]> {
  if (b.bridge < 2) return [];
  const turn = async (to: { view?: unknown; at?: V3; half?: number }) => stay ? null : b.ask("look", { to }).catch(() => null);
  const view = c.pose && sameFrame(live, b.place, c.model) ? cameraFor(c.pose) : null;
  // Turned at once: reading the part may take a second.
  if (view) void turn(view);
  const links = await findHere(b, c.anchors);
  const picks = links.flatMap((l) => l.picks);
  const whole = picks.length ? null : await partHere(b, live, c);
  const items = picks.length ? picks : (whole?.picks ?? []);
  if (items.length) await b.ask("select", { items });
  const first = links.find((l) => l.at);
  const at = first?.at ?? whole?.at;
  if (!view && at) await turn({ at, half: first?.half ?? 100 });
  return links;
}

export async function goToLink(b: Bridge, l: Here) {
  if (l.state !== "here") return;
  await b.ask("select", { items: l.picks });
  if (l.at) await b.ask("look", { to: { at: l.at, half: l.half } });
}
