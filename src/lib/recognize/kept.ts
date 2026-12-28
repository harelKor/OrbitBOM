// Scan's models and the runtime that runs them, fetched once and kept on the device (eye.worker.ts,
// tips.worker.ts share them). A new model needs a new file name: devices keep the old one.
import * as ort from "onnxruntime-web/webgpu";

const FILES = "/scan/";
const KEPT = "orbit-scan-eye"; // public/sw.js leaves this cache alone
const RUNTIME = `ort.wasm?v=${ort.env.versions.web}`; // the runtime and its file must match
export const EYE_GPU = "eye-fp16.onnx";
export const EYE_CPU = "eye-int8.onnx";
export const TEETH = "teeth-1.onnx";
const CURRENT = [RUNTIME, EYE_GPU, EYE_CPU, TEETH];

// One at a time per file: both workers start together and want the same runtime.
export async function keptFile(name: string, onShare?: (share: number) => void): Promise<ArrayBuffer> {
  if (!navigator.locks) return fetchKept(name, onShare);
  return await navigator.locks.request(`scan ${name}`, () => fetchKept(name, onShare));
}
async function fetchKept(name: string, onShare?: (share: number) => void): Promise<ArrayBuffer> {
  const url = FILES + name;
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
    if (total) onShare?.(Math.min(1, got / total));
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

export async function startRuntime(onShare?: (share: number) => void) {
  ort.env.wasm.numThreads = 1; // more need a page cut off from other sites, which breaks our R2 pictures
  ort.env.logLevel = "error";
  ort.env.wasm.wasmBinary = await keptFile(RUNTIME, onShare);
}

// Files of an older model or runtime.
export async function dropOld() {
  const cache = await caches.open(KEPT);
  for (const r of await cache.keys()) {
    const { pathname, search } = new URL(r.url);
    if (!CURRENT.some((f) => FILES + f === pathname + search)) await cache.delete(r);
  }
}

export async function graphicsChip(halves = false): Promise<boolean> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(o?: object): Promise<{ features: Set<string> } | null> } }).gpu;
    const adapter = await gpu?.requestAdapter({ powerPreference: "high-performance" });
    return !!adapter && (!halves || adapter.features.has("shader-f16"));
  } catch {
    return false;
  }
}
