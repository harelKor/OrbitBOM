// The tooth counter's network and the runtime that runs it, fetched once and kept on the device (tips.worker.ts). A
// new network needs a new file name: devices keep the old one.
import * as ort from "onnxruntime-web/wasm";

const FILES = "/scan/";
const KEPT = "orbit-scan-eye"; // public/sw.js leaves this cache alone
const RUNTIME = `ort-cpu.wasm?v=${ort.env.versions.web}`; // the runtime and its file must match
export const TEETH = "teeth-1.onnx";
const CURRENT = [RUNTIME, TEETH];

// One at a time per file: two tabs may start together.
export async function keptFile(name: string): Promise<ArrayBuffer> {
  if (!navigator.locks) return fetchKept(name);
  return await navigator.locks.request(`scan ${name}`, () => fetchKept(name));
}
async function fetchKept(name: string): Promise<ArrayBuffer> {
  const url = FILES + name;
  const cache = await caches.open(KEPT).catch(() => null);
  const hit = await cache?.match(url);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${name}: ${res.status}`);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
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

export async function startRuntime() {
  ort.env.wasm.numThreads = 1; // more need a page cut off from other sites, which breaks our R2 pictures
  ort.env.logLevel = "error";
  ort.env.wasm.wasmBinary = await keptFile(RUNTIME);
}

// Files of an older network or runtime, and the 24-44 MB eye Scan had until 2026-12-31.
export async function dropOld() {
  const cache = await caches.open(KEPT);
  for (const r of await cache.keys()) {
    const { pathname, search } = new URL(r.url);
    if (!CURRENT.some((f) => FILES + f === pathname + search)) await cache.delete(r);
  }
}
