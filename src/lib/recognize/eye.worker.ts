// Scan's eye (Harel, 2026-12-27: "recognizes parts instantly"): a small vision model that runs on the
// device itself and turns a picture into 384 numbers, alike for pictures of the same part. No photo
// leaves the phone and no answer is waited for. The model is Meta's DINOv2-small (Apache-2.0), run by
// onnxruntime-web: on the graphics chip where the browser has WebGPU, else on the processor.
// Built on its own by esbuild (`npm run worker`), like the teeth counter.
import * as ort from "onnxruntime-web/webgpu";
import { EYE_SIZE, PATCHES, type EyeAsk, type EyeSay } from "./eye";
import { dropOld, EYE_CPU, EYE_GPU, graphicsChip, keptFile, startRuntime } from "./kept";

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

const say = (m: EyeSay, move: Transferable[] = []) => postMessage(m, { transfer: move });

const tell = (share: number) => say({ kind: "loading", share });
async function open(): Promise<{ session: ort.InferenceSession; chip: "gpu" | "cpu" }> {
  await startRuntime(tell);
  if (await graphicsChip()) {
    try {
      const session = await ort.InferenceSession.create(await keptFile(EYE_GPU, tell), { executionProviders: ["webgpu"], graphOptimizationLevel: "all" });
      // Compiles its programs now, not on the first part; and some chips give the same answer to every
      // picture (seen 2026-12-28 on a laptop, through DirectML), which would make Scan guess blindly.
      if (await sees(session)) return { session, chip: "gpu" };
      console.warn("Scan: the graphics chip gets the model wrong, using the processor");
      void session.release();
    } catch (e) {
      console.warn("Scan: the graphics chip didn't take the model, using the processor", e);
    }
  }
  return { session: await ort.InferenceSession.create(await keptFile(EYE_CPU, tell), { executionProviders: ["wasm"], graphOptimizationLevel: "all" }), chip: "cpu" };
}

async function run(session: ort.InferenceSession, pictures: Uint8ClampedArray[]) {
  const n = EYE_SIZE * EYE_SIZE;
  const input = new Float32Array(3 * n * pictures.length);
  pictures.forEach((rgba, k) => {
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) input[(k * 3 + c) * n + i] = (rgba[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  });
  const out = await session.run({ pixel_values: new ort.Tensor("float32", input, [pictures.length, 3, EYE_SIZE, EYE_SIZE]) });
  const t = out.last_hidden_state;
  const data = (await t.getData()) as Float32Array;
  const size = data.length / pictures.length;
  return { each: pictures.map((_, k) => data.subarray(k * size, (k + 1) * size)), dim: t.dims[2] };
}
// The graphics chip reads six pictures in the time of two (measured: 240 ms together, 120 each alone), but builds its
// programs anew, for seconds, when a lone one comes after several: one is sent as a pair. The processor gains nothing.
async function runAll(session: ort.InferenceSession, chip: "gpu" | "cpu", pictures: Uint8ClampedArray[]) {
  if (chip === "gpu") return run(session, pictures.length > 1 ? pictures : [pictures[0], pictures[0]]);
  const each: Float32Array[] = [];
  let dim = 0;
  for (const p of pictures) {
    const one = await run(session, [p]);
    each.push(one.each[0]);
    dim = one.dim;
  }
  return { each, dim };
}

// Two pictures that have nothing in common must not look alike.
async function sees(session: ort.InferenceSession): Promise<boolean> {
  const draw = (at: (x: number, y: number) => number) => {
    const p = new Uint8ClampedArray(EYE_SIZE * EYE_SIZE * 4).fill(255);
    for (let i = 0; i < EYE_SIZE * EYE_SIZE; i++) p.fill(at((i % EYE_SIZE) - EYE_SIZE / 2, Math.floor(i / EYE_SIZE) - EYE_SIZE / 2), i * 4, i * 4 + 3);
    return p;
  };
  const { each, dim } = await run(session, [draw((x, y) => (Math.hypot(x, y) < 70 ? 30 : 235)), draw((x) => ((x >> 3) & 1 ? 40 : 200))]);
  const [a, b] = each.map((d) => unit(d.slice(0, dim)));
  const same = a.reduce((s, v, i) => s + v * b[i], 0);
  return Number.isFinite(same) && same < 0.9;
}

const unit = (v: Float32Array) => {
  let s = 0;
  for (const x of v) s += x * x;
  s = Math.sqrt(s) || 1;
  return v.map((x) => x / s);
};

// How unlike the picture's edge each patch is: the edge is the bench, the hand and whatever else is
// behind, so what differs from all of it is the part. 0..1 for each of the 16 × 16 patches. Little that differs stays
// little: stretched to 1 whatever it was, a bare bench got an outline every time (120 of 120 simulated benches; 13 now,
// all with other things lying there, and all 120 parts keep theirs).
const STANDS_OUT = 0.4;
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
  return Float32Array.from(far, (v) => Math.min(1, Math.max(0, (v - lo) / Math.max(STANDS_OUT, hi - lo))));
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
  const { id, pictures, patches } = e.data;
  queue = queue
    .then(async () => {
      const { session, chip } = await opened;
      const from = performance.now();
      const { each, dim } = await runAll(session, chip, pictures);
      const vecs = pictures.map((_, k) => unit(each[k].slice(0, dim)));
      const part = patches ? standsOut(each[0], dim) : null;
      say({ kind: "seen", id, vecs, part, ms: performance.now() - from }, [...vecs.map((v) => v.buffer), ...(part ? [part.buffer] : [])]);
    })
    .catch(() => say({ kind: "seen", id, vecs: null, part: null, ms: 0 }));
});
