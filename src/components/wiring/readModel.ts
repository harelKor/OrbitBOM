import { watchedFetch } from "@/components/viewer/watchedFetch";

// The robot's 3D file, kept on the device: a wiring's file never changes (a new wiring has a new id), so a
// phone in the shop downloads its few megabytes once. Only the newest one or two are kept.
const KEEP = 2;
const CACHE = "orbit-wiring-v1";

async function unzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf, 0, 2);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

// `tell`: how much of it arrived, 0..1.
async function download(url: string, tell: (part: number) => void): Promise<ArrayBuffer> {
  const res = await watchedFetch(url);
  if (!res.ok || !res.body) throw new Error(`wiring file ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const got: Uint8Array<ArrayBuffer>[] = [];
  for (let n = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    got.push(value as Uint8Array<ArrayBuffer>);
    n += value.length;
    if (total) tell(Math.min(1, n / total));
  }
  return new Blob(got).arrayBuffer();
}

export async function readModel(url: string, id: string | null, tell: (part: number) => void): Promise<ArrayBuffer> {
  const cache = id && typeof caches !== "undefined" ? await caches.open(CACHE).catch(() => null) : null;
  const at = `${location.origin}/__wiring/${id}`;
  const hit = await cache?.match(at).catch(() => undefined);
  if (hit) return unzip(await hit.arrayBuffer());
  const buf = await download(url, tell);
  if (cache)
    void (async () => {
      await cache.put(at, new Response(new Blob([buf])));
      for (const old of (await cache.keys()).slice(0, -KEEP)) await cache.delete(old);
    })().catch(() => {}); // full or not allowed: it's only a copy
  return unzip(buf);
}
