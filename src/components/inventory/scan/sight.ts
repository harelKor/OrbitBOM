import type { MatEye } from "@/components/scan/matEye";
import type { OnMat } from "@/lib/scan/matTalk";
import type { Ring } from "@/lib/recognize/tips";
import type { View } from "./hud";

// Watches the camera for Scan's mat (lib/scan/, plan/scan-2.md): finds it several times a second, follows the part on
// it, and once the part lies still takes one sharp photo and has it measured. No drawing here (hud.ts) and no
// deciding (Scanner).

const LIVE = 640; // the live frame's long side, px: enough to find the mat and the part's outline
export const SHARP = 1920; // the photo that's measured
const MIN_MS = 110; // no more often than this
const LOST = 4; // looks in a row without the mat before it's gone
const STILL = { looks: 2, ms: 350, frame: 0.014, mm: 2.5 }; // how still: of the picture's width, and on the sheet
const DOTS = 10;

// What the mat has to say, when there's something the person should do.
export type MatHint = "none" | "half" | "empty" | "colour" | "shiny" | "cutoff" | "part";

export const noView = (): View => ({ box: null, mask: null, w: 0, h: 0, points: [] });

export function startSight(video: HTMLVideoElement, eye: MatEye, say: (hint: MatHint, part: OnMat | null) => void, lying: (part: OnMat, photo: HTMLCanvasElement) => void) {
  let stopped = false;
  let missed = 0;
  let last: { part: OnMat; since: number; looks: number } | null = null;
  const view = noView();
  const live = document.createElement("canvas");
  const running = () => !video.paused && !!video.videoWidth;
  const clear = () => {
    last = null;
    Object.assign(view, noView());
  };

  function frame(c: HTMLCanvasElement, long: number) {
    const k = Math.min(1, long / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * k);
    const h = Math.round(video.videoHeight * k);
    if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(video, 0, 0, w, h);
    return g.getImageData(0, 0, w, h).data;
  }

  async function loop() {
    while (!stopped && eye.works()) {
      const from = performance.now();
      if (running()) {
        const rgba = frame(live, LIVE);
        const { width: w, height: h } = live;
        const s = await eye.look(rgba, w, h, false);
        if (stopped) return;
        if (running() && s) await take(s.mat ? (s.part?.cutOff ? "cutoff" : s.part ? "part" : (s.why ?? "empty")) : s.tags ? "half" : "none", s.part, w, h);
      }
      await new Promise((r) => setTimeout(r, Math.max(16, MIN_MS - (performance.now() - from))));
    }
  }

  async function take(hint: MatHint, part: OnMat | null, w: number, h: number) {
    if (hint === "none" || hint === "half") {
      if (++missed < LOST) return;
      clear();
      return say(hint, null);
    }
    missed = 0;
    if (!part) {
      clear();
      return say(hint, null);
    }
    viewOf(part, w, h, view);
    say(hint, part);
    const now = performance.now();
    if (hint === "cutoff" || !last || moved(last.part, part, w)) {
      last = hint === "cutoff" ? null : { part, since: now, looks: 0 };
      return;
    }
    last = { part, since: last.since, looks: last.looks + 1 };
    if (last.looks < STILL.looks || now - last.since < STILL.ms) return;
    const photo = document.createElement("canvas");
    const rgba = frame(photo, SHARP);
    const sharp = await eye.look(rgba, photo.width, photo.height, true);
    if (stopped || !running()) return;
    last = null;
    if (!sharp?.part?.measured || sharp.part.cutOff) return;
    viewOf(sharp.part, photo.width, photo.height, view);
    lying(sharp.part, photo);
  }

  void loop();
  return {
    view,
    // Something with teeth, seen without the mat: the ring of its tips in a square of the frame.
    ring(r: Ring | null, size: number, box: { sx: number; sy: number; side: number }) {
      if (last || view.of === "mat") return;
      if (!r) return void Object.assign(view, noView());
      ringView(r, size, box, video.videoWidth, video.videoHeight, view);
    },
    onMat: () => view.of === "mat",
    forget: clear,
    stop() {
      stopped = true;
    },
  };
}
export type Sight = ReturnType<typeof startSight>;

const moved = (a: OnMat, b: OnMat, w: number) =>
  Math.hypot(a.middle[0] - b.middle[0], a.middle[1] - b.middle[1]) > STILL.frame * w ||
  Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) > STILL.mm ||
  Math.abs(a.size[0] - b.size[0]) + Math.abs(a.size[1] - b.size[1]) > 2 * STILL.mm;

const MAP = 240; // the light's map of the part: its long side, px

// The part as the scanner's light needs it (hud.ts): a small map of the whole frame, its box and some of its corners.
function viewOf(p: OnMat, w: number, h: number, into: View) {
  const s = MAP / Math.max(w, h);
  const [mw, mh] = [Math.round(w * s), Math.round(h * s)];
  const mask = new Float32Array(mw * mh);
  for (let y = 0; y < mh; y++) {
    const v = Math.floor(((y + 0.5) / s - p.y) * p.k);
    if (v < 0 || v >= p.h) continue;
    for (let x = 0; x < mw; x++) {
      const u = Math.floor(((x + 0.5) / s - p.x) * p.k);
      if (u >= 0 && u < p.w) mask[y * mw + x] = p.mask[v * p.w + u];
    }
  }
  const xs = p.outline.map((q) => q[0] / w);
  const ys = p.outline.map((q) => q[1] / h);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const step = Math.max(1, Math.ceil(p.outline.length / DOTS));
  Object.assign(into, { of: "mat", mask, w: mw, h: mh, box: { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 }, points: p.outline.filter((_, i) => i % step === 0).map(([x, y]) => ({ x: x / w, y: y / h })) });
}

function ringView(r: Ring, size: number, box: { sx: number; sy: number; side: number }, w: number, h: number, into: View) {
  const k = box.side / size;
  const [cx, cy, a, b] = [box.sx + r.x * k, box.sy + r.y * k, r.a * k, r.b * k];
  const [c, s] = [Math.cos(r.turn), Math.sin(r.turn)];
  const m = MAP / Math.max(w, h);
  const [mw, mh] = [Math.round(w * m), Math.round(h * m)];
  const mask = new Float32Array(mw * mh);
  for (let y = 0; y < mh; y++)
    for (let x = 0; x < mw; x++) {
      const [dx, dy] = [(x + 0.5) / m - cx, (y + 0.5) / m - cy];
      const far = Math.hypot((dx * c + dy * s) / a, (-dx * s + dy * c) / b);
      mask[y * mw + x] = Math.max(0, Math.min(1, (1.03 - far) * 12));
    }
  const rx = Math.hypot(a * c, b * s);
  const ry = Math.hypot(a * s, b * c);
  const points = Array.from({ length: 8 }, (_, i) => {
    const [p, q] = [a * Math.cos((i * Math.PI) / 4), b * Math.sin((i * Math.PI) / 4)];
    return { x: (cx + p * c - q * s) / w, y: (cy + p * s + q * c) / h };
  });
  Object.assign(into, { of: "ring", mask, w: mw, h: mh, box: { x: (cx - rx) / w, y: (cy - ry) / h, w: (2 * rx) / w, h: (2 * ry) / h }, points });
}
