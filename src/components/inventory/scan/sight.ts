import { EYE_SIZE, PATCHES } from "@/lib/recognize/eye";
import { eyeSquare, type Box, type FindAsk, type FindSay, type Hint, type Point } from "@/lib/recognize/find";
import { FRAMES, type Look, type Shelf } from "@/lib/recognize/looks";
import { eyeState, look } from "./eye";

// What Scan sees, live: the part's outline many times a second (find.worker.ts), and the eye's look at
// it, compared with the shelf, as fast as the device goes. No drawing here (hud.ts) and no deciding
// (ScanButton).

const FIND_SIDE = 96; // the frame's long side for the outline, px
const FIND_MS = 55; // no more often than this
const HINT_MS = 900; // the eye's map is of where the part was: soon out of date
const GONE = 5; // empty frames in a row before the part is let go
const RECENT = 8; // looks kept for the kind of part
const OTHER = 0.5; // two looks less alike than this are of two different things

export type View = { box: Box | null; mask: Float32Array | null; w: number; h: number; points: Point[] };

const dot = (a: Look, b: Look) => a.reduce((s, x, i) => s + x * b[i], 0);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

// `onOther`: what was in front of the camera isn't any more: it's gone, or something else is shown. `also`:
// something else that wants the eye after each look (the BOM's parts, scan/partFinder.ts).
export function startSight(video: HTMLVideoElement, shelf: () => Shelf | null, onLook: (frames: Float32Array[]) => void, onOther: (gone: boolean) => void, also?: (video: HTMLVideoElement, view: View) => Promise<void>) {
  let stopped = false;
  let worker: Worker | null = null;
  let answer: ((s: FindSay) => void) | null = null;
  try {
    worker = new Worker("/scan/find.js");
    worker.onmessage = (e: MessageEvent<FindSay>) => answer?.(e.data);
    worker.onerror = () => {
      worker?.terminate();
      worker = null;
      answer?.({ id: 0, found: null, points: [] });
    };
  } catch {
    // no outline then; the middle of the picture is looked at
  }

  const view: View = { box: null, mask: null, w: 0, h: 0, points: [] };
  let hint: (Hint & { at: number }) | null = null;
  let empty = 0;
  let frames: { shelf: Shelf; likeness: Float32Array[] }[] = [];
  let last: Look | null = null;
  let seen: Look[] | null = null; // the newest looks, for learning
  let recent: Look[] = []; // and the last few of them, for what kind of part it is

  const forget = () => {
    frames = [];
    last = seen = null;
    recent = [];
  };
  const running = () => !video.paused && !!video.videoWidth;
  const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const small = document.createElement("canvas");
  async function findLoop() {
    const g = small.getContext("2d", { willReadFrequently: true })!;
    let id = 0;
    while (!stopped && worker) {
      const from = performance.now();
      if (running()) {
        const k = FIND_SIDE / Math.max(video.videoWidth, video.videoHeight);
        const w = Math.round(video.videoWidth * k);
        const h = Math.round(video.videoHeight * k);
        if (small.width !== w || small.height !== h) Object.assign(small, { width: w, height: h });
        g.drawImage(video, 0, 0, w, h);
        const rgba = g.getImageData(0, 0, w, h).data;
        const fresh = hint && from - hint.at < HINT_MS ? { grid: hint.grid, size: hint.size, box: hint.box } : null;
        const s = await new Promise<FindSay>((r) => {
          answer = r;
          worker!.postMessage({ id: ++id, rgba, w, h, hint: fresh } satisfies FindAsk, [rgba.buffer]);
        });
        if (stopped) return;
        take(s, w, h);
      }
      await nap(Math.max(8, FIND_MS - (performance.now() - from)));
    }
  }
  function take(s: FindSay, w: number, h: number) {
    const f = s.found;
    if (!f) {
      if (++empty >= GONE && view.box) {
        view.box = view.mask = null;
        view.points = [];
        forget();
        onOther(true);
      }
      return;
    }
    empty = 0;
    const old = view.mask;
    view.mask = old && view.w === w && view.h === h ? f.mask.map((v, i) => mix(old[i], v, 0.55)) : f.mask;
    const b = view.box;
    view.box = b ? { x: mix(b.x, f.box.x, 0.5), y: mix(b.y, f.box.y, 0.5), w: mix(b.w, f.box.w, 0.5), h: mix(b.h, f.box.h, 0.5) } : f.box;
    Object.assign(view, { w, h, points: s.points });
  }

  const crop = document.createElement("canvas");
  const cut = document.createElement("canvas");
  const shape = document.createElement("canvas");
  crop.width = crop.height = cut.width = cut.height = EYE_SIZE;
  async function eyeLoop() {
    const g = crop.getContext("2d", { willReadFrequently: true })!;
    const m = cut.getContext("2d", { willReadFrequently: true })!;
    while (!stopped) {
      if (!running() || eyeState().kind !== "ready") {
        await nap(80);
        continue;
      }
      const { videoWidth: vw, videoHeight: vh } = video;
      const sq = eyeSquare(view.box, vw, vh);
      g.fillStyle = "#808080";
      g.fillRect(0, 0, EYE_SIZE, EYE_SIZE);
      g.drawImage(video, sq.x, sq.y, sq.side, sq.side, 0, 0, EYE_SIZE, EYE_SIZE);
      // The same picture with only the part on white, like a shop's picture of it.
      const masked = !!view.mask && !!view.box;
      if (masked) {
        paintMask(shape, view);
        const k = view.w / vw;
        m.globalCompositeOperation = "copy";
        m.imageSmoothingEnabled = true;
        m.drawImage(shape, sq.x * k, sq.y * k, sq.side * k, sq.side * k, 0, 0, EYE_SIZE, EYE_SIZE);
        m.globalCompositeOperation = "source-in";
        m.drawImage(crop, 0, 0);
        m.globalCompositeOperation = "destination-over";
        m.fillStyle = "#fff";
        m.fillRect(0, 0, EYE_SIZE, EYE_SIZE);
      }
      const at = performance.now();
      const a = await look(g.getImageData(0, 0, EYE_SIZE, EYE_SIZE).data, true);
      if (stopped) return;
      if (!a) {
        await nap(80);
        continue;
      }
      // A bare bench: what it looks like says nothing about the part laid there next (44 teeth counted five times
      // over were passed over, as the looks at the bench said "fastener").
      const bare = !!worker && !masked;
      if (a.part) hint = { grid: a.part, size: PATCHES, box: { x: sq.x / vw, y: sq.y / vh, w: sq.side / vw, h: sq.side / vh }, at };
      if (bare) {
        if (running() && !view.box) {
          forget();
          onLook([]);
        }
        continue;
      }
      const b = masked ? await look(m.getImageData(0, 0, EYE_SIZE, EYE_SIZE).data) : null;
      if (stopped || !running()) continue;
      if (last && dot(last, a.vec) < OTHER) {
        forget();
        onOther(false);
      }
      last = a.vec;
      seen = b ? [a.vec, b.vec] : [a.vec];
      recent = [...recent, ...seen].slice(-RECENT);
      if (also) await also(video, view);
      if (stopped || !running() || !seen) continue;
      const s = shelf();
      if (!s?.size) {
        onLook([]);
        continue;
      }
      frames = [...frames.filter((f) => f.shelf === s), { shelf: s, likeness: seen.map(s.compare) }].slice(-FRAMES);
      onLook(frames.flatMap((f) => f.likeness));
    }
  }

  void findLoop();
  void eyeLoop();
  return {
    view,
    looks: () => seen,
    recent: () => recent,
    seenFrames: () => frames.length,
    // The outline is being looked for: with none, there's nothing in front of the camera.
    outlines: () => !!worker,
    // The square to count teeth in: round the part, whole, with room for its edge.
    square: () => eyeSquare(view.box, video.videoWidth, video.videoHeight, 1.16),
    forget,
    stop() {
      stopped = true;
      worker?.terminate();
      worker = null;
      answer?.({ id: 0, found: null, points: [] });
    },
  };
}
export type Sight = ReturnType<typeof startSight>;

// The outline as see-through: a sharper edge than the small map's own blur.
function paintMask(c: HTMLCanvasElement, v: View) {
  c.width = v.w;
  c.height = v.h;
  const g = c.getContext("2d")!;
  const d = g.createImageData(v.w, v.h);
  for (let i = 0; i < v.mask!.length; i++) d.data[i * 4 + 3] = Math.min(1, Math.max(0, (v.mask![i] - 0.25) * 2.5)) * 255;
  g.putImageData(d, 0, 0);
}
