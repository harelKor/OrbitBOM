// A download that gives up when it stops moving. On the shop's Wi-Fi a phone can change access
// point mid-download and the stream goes silent without an error: the 3D view then waited for
// good, with no Retry. This is a watchdog, not a time limit: every piece that arrives resets it, so
// a slow download that keeps moving is never cut. A stalled one fails like a lost connection, and
// the viewer's own failed / Retry path takes over. Runs in workers and pages alike.

export const STALL_MS = 20_000;

export async function watchedFetch(url: string, quiet = STALL_MS, fetcher: typeof fetch = fetch): Promise<Response> {
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => ctl.abort(new Error("The download stopped")), quiet);
  };
  const stop = () => clearTimeout(timer);
  arm();
  let res: Response;
  try {
    res = await fetcher(url, { signal: ctl.signal });
  } catch (err) {
    stop();
    throw err;
  }
  // A refusal isn't read by the caller, and nothing more to watch without a body.
  if (!res.ok || !res.body) {
    stop();
    return res;
  }
  arm();
  const watch = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, out) {
      arm();
      out.enqueue(chunk);
    },
    flush: stop,
  });
  // When the watchdog fires the body errors (the request is aborted), and the reader with it.
  return new Response(res.body.pipeThrough(watch), { status: res.status, statusText: res.statusText, headers: res.headers });
}
