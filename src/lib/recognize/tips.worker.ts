// Counts teeth off the page's main thread (Harel, 2026-12-28): our own small network marks every tooth's
// tip on the camera's picture, on the graphics chip where there is one, and tips.ts counts them. Built on
// its own by esbuild (`npm run worker`).
import * as ort from "onnxruntime-web/webgpu";
import { graphicsChip, keptFile, startRuntime, TEETH } from "./kept";
import { countTips, TIPS_MAP, TIPS_SIZE, type TipsAsk, type TipsSay } from "./tips";

const say = (m: TipsSay) => postMessage(m);

async function run(session: ort.InferenceSession, rgba: ArrayLike<number>) {
  const n = TIPS_SIZE * TIPS_SIZE;
  const x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = rgba[i * 4 + c] / 255 - 0.5;
  const { y } = await session.run({ x: new ort.Tensor("float32", x, [1, 3, TIPS_SIZE, TIPS_SIZE]) });
  return (await y.getData()) as Float32Array;
}

const blank = new Uint8ClampedArray(TIPS_SIZE * TIPS_SIZE * 4);
async function open(): Promise<{ session: ort.InferenceSession; chip: "gpu" | "cpu" }> {
  await startRuntime();
  if (await graphicsChip()) {
    try {
      const session = await ort.InferenceSession.create(await keptFile(TEETH), { executionProviders: ["webgpu"], graphOptimizationLevel: "all" });
      await run(session, blank);
      return { session, chip: "gpu" };
    } catch (e) {
      console.warn("Scan: teeth are counted on the processor", e);
    }
  }
  return { session: await ort.InferenceSession.create(await keptFile(TEETH), { executionProviders: ["wasm"], graphOptimizationLevel: "all" }), chip: "cpu" };
}

const opened = open();
opened.then(
  ({ chip }) => say({ kind: "ready", chip }),
  (e) => say({ kind: "failed", why: String(e) }),
);

let queue: Promise<unknown> = opened;
addEventListener("message", (e: MessageEvent<TipsAsk>) => {
  const { id, rgba } = e.data;
  queue = queue
    .then(async () => {
      const { session } = await opened;
      const from = performance.now();
      const y = await run(session, rgba);
      const n = TIPS_MAP * TIPS_MAP;
      say({ kind: "counted", id, tips: countTips(y.subarray(0, n), y.subarray(n, 2 * n), TIPS_MAP), ms: performance.now() - from });
    })
    .catch(() => say({ kind: "counted", id, tips: null, ms: 0 }));
});
