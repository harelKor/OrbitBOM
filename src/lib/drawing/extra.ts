// Views added with the drawing editor's Add view (Harel, 2026-11-21). A straight one (the
// camera on one of the view cube's faces, at any quarter turn) is a real measured view, made
// again from the part's kept geometry (bodyPack.ts) each time, so it follows the part like the
// drawing's own views. An angled one is a picture drawn in the browser (picture.ts) and kept in
// R2; it has no lines to dimension. A section (section.ts) is measured too, kept as it was cut, and
// so is an outline (`out`): the back, a side or an isometric with its hidden lines left out.

import type { DrawingEdits } from "@/db/schema";
import type { Body, V3 } from "./brep";
import { cross, unit } from "./brep";
import { straightView, type View } from "./read";

export type Extra = NonNullable<DrawingEdits["extra"]>[number];
// `section`: its name, the direction it's seen from and where along it it cuts.
export type ExtraView = { key: string; view: View; href?: string; section?: { name: string; w: V3; at: number } };

// Within 1° of an axis: that axis, else null.
export function snapAxis(v: V3): V3 | null {
  const u = unit(v);
  const i = [0, 1, 2].find((k) => Math.abs(u[k]) > Math.cos(Math.PI / 180));
  if (i === undefined) return null;
  const out: V3 = [0, 0, 0];
  out[i] = Math.sign(u[i]);
  return out;
}

// Straight when both the camera's direction and its right lie on axes.
export function isStraight(dir: V3, right: V3) {
  return !!snapAxis(dir) && !!snapAxis(right);
}

export function extraView(body: Body | null, x: Extra, href?: string | null): ExtraView | null {
  if (x.pic) return href ? { key: x.key, view: { w: x.pic.w, h: x.pic.h, lines: [], holes: [] }, href } : null;
  if (x.sec) {
    const { name, at, w, h, o, lines, cut, holes } = x.sec;
    // The cut faces' outlines are lines of the view like the rest: drawn, snapped to, dimensioned.
    return { key: x.key, view: { w, h, lines: [...cut.flatMap(sides), ...lines], cut, holes, axes: { w: x.dir, h: x.right, o } }, section: { name, w: x.dir, at } };
  }
  if (x.out) {
    const { w, h, o, lines, holes, iso } = x.out;
    return { key: x.key, view: { w, h, lines, holes, ...(iso ? { iso } : { axes: { w: x.dir, h: x.right, o } }) } };
  }
  const [w, h] = [snapAxis(x.dir), snapAxis(x.right)];
  if (!body || !w || !h || Math.abs(cross(w, h).reduce((t, c) => t + Math.abs(c), 0) - 1) > 1e-6) return null;
  return { key: x.key, view: straightView(body, w, h) };
}

// A closed outline as its sides, each straight one a line of its own that the Dimension tool can
// take: broken at corners, and where a long straight side runs into a curve. A circle stays whole.
export function sides(loop: [number, number][]): [number, number][][] {
  const ring = loop.slice(0, -1);
  const n = ring.length;
  const step = (i: number) => [ring[(i + 1) % n][0] - ring[i % n][0], ring[(i + 1) % n][1] - ring[i % n][1]];
  const corner = ring.map((_, i) => {
    const [a, b] = [step(i + n - 1), step(i)];
    const [la, lb] = [Math.hypot(...a), Math.hypot(...b)];
    const turn = Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]));
    return turn > Math.PI / 9 || Math.max(la, lb) > Math.max(2, 3 * Math.min(la, lb));
  });
  const first = corner.indexOf(true);
  if (first < 0) return [loop];
  const out: [number, number][][] = [];
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n;
    if (corner[i]) out.push([ring[i]]);
    out[out.length - 1].push(ring[(i + 1) % n]);
  }
  return out;
}

// Every added view that can be shown: a straight one needs the geometry, a picture its file.
export function extraViews(body: Body | null, extra: Extra[] | undefined, hrefs: Record<string, string | null> = {}): ExtraView[] {
  return (extra ?? []).flatMap((x) => extraView(body, x, hrefs[x.key]) ?? []);
}

// The R2 file of an angled view's picture.
export const pictureKey = (partId: string, key: string) => `drawings/${partId}/${key}.png`;
