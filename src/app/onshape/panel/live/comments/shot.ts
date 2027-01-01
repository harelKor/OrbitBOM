"use client";

import type { SnipDraft } from "@/components/review/Snip";
import { middleAt, toWorld, viewAt } from "@/lib/panel/live";
import type { V3 } from "@/lib/model/topology";
import type { Region } from "@/lib/panel/bridge";
import type { Bridge } from "../useBridge";

// A picture of Onshape's 3D view for a comment, whole or a rectangle of it, with the camera it was taken with.
export type Shot = SnipDraft & { view: unknown };

const MAX_SIDE = 1800; // px: what a comment shows; the upload takes up to 4 MB

export async function takeShot({ ask }: Pick<Bridge, "ask">, region?: Region): Promise<Shot> {
  const p = await ask("picture");
  const img = new Image();
  img.src = p.dataUrl;
  await img.decode();
  const r = region ?? { x: 0, y: 0, w: 1, h: 1 };
  const [sw, sh] = [Math.max(1, r.w * img.naturalWidth), Math.max(1, r.h * img.naturalHeight)];
  const k = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(sw * k));
  out.height = Math.max(1, Math.round(sh * k));
  out.getContext("2d")!.drawImage(img, r.x * img.naturalWidth, r.y * img.naturalHeight, sw, sh, 0, 0, out.width, out.height);
  return { dataUrl: out.toDataURL("image/jpeg", 0.88), w: out.width, h: out.height, strokes: [], view: p.view };
}

// The member drags a rectangle; null when they let it be.
export async function takeSnip(b: Pick<Bridge, "ask">): Promise<Shot | null> {
  const region = await b.ask("region");
  return region ? takeShot(b, region) : null;
}

// The camera as the CAD page's view: as deep as the picked point, or as the model when nothing is picked.
export async function viewOf(b: Bridge, camera: unknown, point: V3 | null) {
  const near = point ?? middle((await b.ask("copies", {}).catch(() => [])).map((c) => toWorld(c.t, [0, 0, 0])));
  return viewAt(camera, middleAt(camera, near));
}
const middle = (list: V3[]): V3 => [0, 1, 2].map((k) => list.reduce((n, p) => n + p[k], 0) / (list.length || 1)) as V3;
