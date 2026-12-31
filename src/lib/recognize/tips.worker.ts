// Counts teeth off the page's main thread (Harel, 2026-12-28): our own small network marks every tooth's
// tip on the camera's picture and tips.ts counts them. On the processor, which it's small enough for: a count takes
// 50 ms there, and it's ready 0.4 s after Scan opens, where a graphics chip needed 3.4 s to build its programs
// (measured). Built on its own by esbuild (`npm run worker`).
import * as ort from "onnxruntime-web/wasm";
import { dropOld, keptFile, startRuntime, TEETH } from "./kept";
import { countTips, TIPS_MAP, TIPS_SIZE, type TipsAsk, type TipsSay } from "./tips";

const say = (m: TipsSay) => postMessage(m);

async function run(session: ort.InferenceSession, rgba: ArrayLike<number>) {
  const n = TIPS_SIZE * TIPS_SIZE;
  const x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = rgba[i * 4 + c] / 255 - 0.5;
  const { y } = await session.run({ x: new ort.Tensor("float32", x, [1, 3, TIPS_SIZE, TIPS_SIZE]) });
  return (await y.getData()) as Float32Array;
}

async function open(): Promise<ort.InferenceSession> {
  await startRuntime();
  return ort.InferenceSession.create(await keptFile(TEETH), { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
}

const opened = open();
opened.then(
  () => {
    say({ kind: "ready" });
    void dropOld().catch(() => {});
  },
  (e) => say({ kind: "failed", why: String(e) }),
);

let queue: Promise<unknown> = opened;
addEventListener("message", (e: MessageEvent<TipsAsk>) => {
  const { id, rgba } = e.data;
  queue = queue
    .then(async () => {
      const session = await opened;
      const from = performance.now();
      const y = await run(session, rgba);
      const n = TIPS_MAP * TIPS_MAP;
      say({ kind: "counted", id, tips: countTips(y.subarray(0, n), y.subarray(n, 2 * n), TIPS_MAP), ms: performance.now() - from });
    })
    .catch(() => say({ kind: "counted", id, tips: null, ms: 0 }));
});
