import { describe, expect, it } from "vitest";
import { watchedFetch } from "./watchedFetch";

// A pretend server: sends `pieces` one every `gap` ms, then goes silent when `stallAfter` is set.
// Its body errors when the request is aborted, as a browser's does.
function server(pieces: number, gap: number, stallAfter?: number): typeof fetch {
  return (async (_url: string, init?: RequestInit) => {
    const signal = init!.signal!;
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        signal.addEventListener("abort", () => c.error(signal.reason));
      },
      async pull(c) {
        if (stallAfter !== undefined && sent >= stallAfter) return new Promise<void>(() => {}); // never answers
        await new Promise((r) => setTimeout(r, gap));
        if (signal.aborted) return;
        if (sent === pieces) return c.close();
        sent++;
        c.enqueue(new Uint8Array([sent]));
      },
    });
    return new Response(body, { status: 200 });
  }) as typeof fetch;
}

describe("watchedFetch", () => {
  it("lets a slow download that keeps moving finish, however long it takes", async () => {
    // 12 pieces 25 ms apart: 300 ms in all, far over the 80 ms of quiet allowed.
    const res = await watchedFetch("x", 80, server(12, 25));
    expect(new Uint8Array(await res.arrayBuffer())).toHaveLength(12);
  });

  it("fails a download that goes silent", async () => {
    const res = await watchedFetch("x", 80, server(12, 10, 3));
    const started = Date.now();
    await expect(res.arrayBuffer()).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("fails when the server never answers at all", async () => {
    const silent = ((_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason)))) as typeof fetch;
    await expect(watchedFetch("x", 50, silent)).rejects.toThrow(/stopped/);
  });

  it("hands back a refusal as it came", async () => {
    const res = await watchedFetch("x", 50, (async () => new Response("no", { status: 403 })) as typeof fetch);
    expect(res.status).toBe(403);
  });
});
