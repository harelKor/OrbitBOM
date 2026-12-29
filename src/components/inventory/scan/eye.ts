import type { EyeAsk, EyeSay } from "@/lib/recognize/eye";
import type { Look } from "@/lib/recognize/looks";

// Scan's eye (lib/recognize/eye.worker.ts) as the page uses it: one worker for the whole visit, so the
// second scan starts with it already open. It rests a while after the last scan, to give the phone its memory back.

export type EyeState = { kind: "off" | "failed" } | { kind: "loading"; share: number } | { kind: "ready"; chip: "gpu" | "cpu" };
export type Seen = { vecs: Look[]; part: Float32Array | null; ms: number }; // a look per picture

const REST_MS = 300_000;
const LOST = 5; // pictures in a row it couldn't take: a phone took the graphics chip away meanwhile

let worker: Worker | null = null;
let state: EyeState = { kind: "off" };
let next = 0;
let resting = 0;
let lost = 0;
const waiting = new Map<number, (s: Seen | null) => void>();
const listeners = new Set<(s: EyeState) => void>();

function become(s: EyeState) {
  state = s;
  listeners.forEach((l) => l(s));
}
function close(s: EyeState) {
  worker?.terminate();
  worker = null;
  waiting.forEach((done) => done(null));
  waiting.clear();
  become(s);
}

export const eyeState = () => state;
export function onEye(l: (s: EyeState) => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function openEye() {
  clearTimeout(resting);
  if (worker) return;
  try {
    worker = new Worker("/scan/eye.js", { type: "module" });
  } catch {
    return become({ kind: "failed" });
  }
  become({ kind: "loading", share: 0 });
  worker.onerror = () => close({ kind: "failed" });
  worker.onmessage = (e: MessageEvent<EyeSay>) => {
    const m = e.data;
    if (m.kind === "loading") become({ kind: "loading", share: m.share });
    else if (m.kind === "ready") become({ kind: "ready", chip: m.chip });
    else if (m.kind === "failed") {
      console.warn("Scan can't recognize parts on this device", m.why);
      close({ kind: "failed" });
    } else {
      waiting.get(m.id)?.(m.vecs && { vecs: m.vecs, part: m.part, ms: m.ms });
      waiting.delete(m.id);
      lost = m.vecs ? 0 : lost + 1;
      if (lost >= LOST) {
        lost = 0;
        close({ kind: "off" });
        openEye();
      }
    }
  };
}

export function restEye() {
  clearTimeout(resting);
  resting = window.setTimeout(() => close({ kind: "off" }), REST_MS);
}

// What the eye makes of these 224 px squares, all at once (on a graphics chip six take as long as two); null when it
// can't. `patches`: where the part is in the first of them, too. The pictures move to the worker.
export function look(pictures: Uint8ClampedArray[], patches = false): Promise<Seen | null> {
  if (!worker || state.kind !== "ready") return Promise.resolve(null);
  const id = ++next;
  return new Promise((done) => {
    waiting.set(id, done);
    worker!.postMessage({ id, pictures, patches } satisfies EyeAsk, pictures.map((p) => p.buffer));
  });
}
