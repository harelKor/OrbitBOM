// Scan's eye (Harel, 2026-12-27: "recognizes parts instantly"): a small vision model that runs on the
// device itself and turns a picture into 384 numbers, alike for pictures of the same part. No photo
// leaves the phone and no answer is waited for. The model is Meta's DINOv2-small (Apache-2.0), run by
// onnxruntime-web: on the graphics chip where the browser has WebGPU, else on the processor.
// Built on its own by esbuild (`npm run worker`), like the teeth counter.
import * as ort from "onnxruntime-web/webgpu";
import { EYE_SIZE, PATCHES, type EyeAsk, type EyeSay } from "./eye";

const FILES = "/scan/";
const KEPT = "orbit-scan-eye"; // the model stays on the device; public/sw.js leaves this cache alone
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

const say = (m: EyeSay, move: Transferable[] = []) => postMessage(m, { transfer: move });

ort.env.wasm.numThreads = 1; // more need a page cut off from other sites, which breaks our R2 pictures
ort.env.logLevel = "error";

// A file from the device, or fetched once and kept, telling how far it is.
const used: string[] = [];
async function file(name: string): Promise<ArrayBuffer> {
  const url = FILES + name;
  used.push(url);
  const cache = await caches.open(KEPT).catch(() => null);
  const hit = await cache?.match(url);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${name}: ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (total) say({ kind: "loading", share: Math.min(1, got / total) });
  }
  const all = new Uint8Array(got);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  await cache?.put(url, new Response(all, { headers: { "content-type": "application/octet-stream" } })).catch(() => {});
  return all.buffer;
}

async function hasGpu(): Promise<boolean> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(o?: object): Promise<{ features: Set<string> } | null> } }).gpu;
    return !!(await gpu?.requestAdapter({ powerPreference: "high-performance" }))?.features.has("shader-f16");
  } catch {
    return false;
  }
}

// Files of an older model or runtime.
async function dropOld() {
  const cache = await caches.open(KEPT);
  for (const r of await cache.keys()) {
    const { pathname, search } = new URL(r.url);
    if (!used.includes(pathname + search)) await cache.delete(r);
  }
}

async function open(): Promise<{ session: ort.InferenceSession; chip: "gpu" | "cpu" }> {
  // Given as bytes, so the runtime is kept on the device too. Its version is in the name: the two must match.
  ort.env.wasm.wasmBinary = await file(`ort.wasm?v=${ort.env.versions.web}`);
  if (await hasGpu()) {
    try {
      const session = await ort.InferenceSession.create(await file("eye-fp16.onnx"), { executionProviders: ["webgpu"], graphOptimizationLevel: "all" });
      await run(session, new Uint8ClampedArray(EYE_SIZE * EYE_SIZE * 4)); // compiles its programs now, not on the first part
      return { session, chip: "gpu" };
    } catch (e) {
      console.warn("Scan: the graphics chip didn't take the model, using the processor", e);
    }
  }
  return { session: await ort.InferenceSession.create(await file("eye-int8.onnx"), { executionProviders: ["wasm"], graphOptimizationLevel: "all" }), chip: "cpu" };
}

async function run(session: ort.InferenceSession, rgba: Uint8ClampedArray) {
  const n = EYE_SIZE * EYE_SIZE;
  const input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) input[c * n + i] = (rgba[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  const out = await session.run({ pixel_values: new ort.Tensor("float32", input, [1, 3, EYE_SIZE, EYE_SIZE]) });
  const t = out.last_hidden_state;
  const data = (await t.getData()) as Float32Array;
  return { data, dim: t.dims[2] };
}

const unit = (v: Float32Array) => {
  let s = 0;
  for (const x of v) s += x * x;
  s = Math.sqrt(s) || 1;
  return v.map((x) => x / s);
};

// How unlike the picture's edge each patch is: the edge is the bench, the hand and whatever else is
// behind, so what differs from all of it is the part. 0..1 for each of the 16 × 16 patches.
function standsOut(data: Float32Array, dim: number): Float32Array {
  const P = PATCHES;
  const patch: Float32Array[] = [];
  for (let i = 0; i < P * P; i++) patch.push(unit(data.slice((i + 1) * dim, (i + 2) * dim)));
  const edge = patch.filter((_, i) => i < P || i >= P * (P - 1) || i % P === 0 || i % P === P - 1);
  const far = patch.map((p) => {
    const near = [-1, -1, -1]; // the three edge patches most like it
    for (const e of edge) {
      let s = 0;
      for (let k = 0; k < dim; k++) s += p[k] * e[k];
      if (s > near[0]) {
        near[0] = s;
        near.sort((a, b) => a - b);
      }
    }
    return 1 - (near[0] + near[1] + near[2]) / 3;
  });
  const sorted = [...far].sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.1)];
  const hi = sorted[Math.floor(sorted.length * 0.95)];
  return Float32Array.from(far, (v) => Math.min(1, Math.max(0, (v - lo) / Math.max(0.08, hi - lo))));
}

const opened = open();
opened.then(
  ({ chip }) => {
    say({ kind: "ready", chip });
    dropOld().catch(() => {});
  },
  (e) => say({ kind: "failed", why: String(e) }),
);

let queue: Promise<unknown> = opened;
addEventListener("message", (e: MessageEvent<EyeAsk>) => {
  const { id, rgba, patches } = e.data;
  queue = queue
    .then(async () => {
      const { session } = await opened;
      const from = performance.now();
      const { data, dim } = await run(session, rgba);
      const vec = unit(data.slice(0, dim));
      const part = patches ? standsOut(data, dim) : null;
      say({ kind: "seen", id, vec, part, ms: performance.now() - from }, part ? [vec.buffer, part.buffer] : [vec.buffer]);
    })
    .catch(() => say({ kind: "seen", id, vec: null, part: null, ms: 0 }));
});
