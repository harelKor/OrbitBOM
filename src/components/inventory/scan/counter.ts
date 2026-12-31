import { countTeethInRing, type TeethResult } from "@/lib/recognize/teeth";
import { TIPS_SIZE, type Ring, type TipsAsk, type TipsSay } from "@/lib/recognize/tips";

// Counts a gear's teeth in the camera's picture, in the background: with our network (tips.worker.ts),
// kept open between scans; only where it can't run, with the older counter (teeth.worker.ts),
// which sees teeth on a plate now and then, and on the page itself if even that worker fails, so a scan never hangs
// (2026-11-12: a build that shipped the worker uncompiled left Capture on "Reading…").

export type Count = {
  teeth: number | null;
  confidence: number;
  ring: number; // 0..1: a ring of teeth is there, counted or not
  bore: "hex" | "round" | null;
  round: Ring | null; // through the tips, in the network's map
};

const ANSWER_MS = 1000;
const NET_MS = 4000;
const REST_MS = 300_000;
const LOST = 5; // pictures in a row it couldn't take: a phone took the graphics chip away meanwhile
const OLD_SURE = 0.32; // the older counter is wrong more often: three frames have to agree

let net: Worker | null = null;
let ready = false;
let failed = false;
let resting = 0;
let lost = 0;
let next = 0;
const waiting = new Map<number, (m: Extract<TipsSay, { kind: "counted" }> | null) => void>();

function closeNet() {
  net?.terminate();
  net = null;
  ready = false;
  waiting.forEach((done) => done(null));
  waiting.clear();
}
function openNet() {
  clearTimeout(resting);
  if (net) return;
  failed = false; // a download that broke off is tried again at the next scan
  const fail = (why: unknown) => {
    console.warn("Scan's tooth network can't run here", why);
    failed = true;
    closeNet();
  };
  try {
    net = new Worker("/scan/tips.js", { type: "module" });
  } catch (e) {
    return fail(e);
  }
  net.onerror = fail;
  net.onmessage = (e: MessageEvent<TipsSay>) => {
    const m = e.data;
    if (m.kind === "ready") ready = true;
    else if (m.kind === "failed") fail(m.why);
    else {
      waiting.get(m.id)?.(m);
      waiting.delete(m.id);
    }
  };
}
const askNet = (rgba: Uint8ClampedArray) =>
  new Promise<Extract<TipsSay, { kind: "counted" }> | null>((done) => {
    const id = ++next;
    const timer = window.setTimeout(() => (waiting.delete(id), done(null)), NET_MS);
    waiting.set(id, (m) => (clearTimeout(timer), done(m)));
    const copy = rgba.slice();
    net!.postMessage({ id, rgba: copy } satisfies TipsAsk, [copy.buffer]);
  });

const fromOld = (r: TeethResult | null): Count | null => r && { teeth: r.teeth, confidence: r.teeth ? OLD_SURE : 0, ring: r.teeth ? 0.4 : 0, bore: r.bore, round: null };

export function startCounter() {
  openNet();
  let old: ReturnType<typeof startOld> | null = null;
  return {
    size: TIPS_SIZE,
    // The mat's one sharp photo can come before the network has opened: it's worth a wait.
    async opened(ms: number) {
      for (const end = performance.now() + ms; net && !ready && !failed && performance.now() < end; ) await new Promise((r) => setTimeout(r, 50));
    },
    async count(rgba: Uint8ClampedArray, size: number): Promise<Count | null> {
      if (ready && net && size === TIPS_SIZE) {
        const m = await askNet(rgba);
        lost = m?.tips ? 0 : lost + 1;
        if (lost >= LOST) {
          lost = 0;
          closeNet();
          openNet();
        }
        if (m?.tips) return { teeth: m.tips.teeth, confidence: m.tips.confidence, ring: m.tips.toothed, bore: null, round: m.tips.ring };
        return null;
      }
      if (!failed) return null; // still opening: a moment without a count beats a wrong one
      return fromOld(await (old ??= startOld()).count(rgba, size));
    },
    stop() {
      old?.stop();
      clearTimeout(resting);
      resting = window.setTimeout(closeNet, REST_MS);
    },
  };
}
export type Counter = ReturnType<typeof startCounter>;

function startOld() {
  let worker: Worker | null = null;
  try {
    worker = new Worker("/teeth-worker.js");
  } catch {
    worker = null;
  }
  const asked = new Map<number, { resolve: (r: TeethResult | null) => void; rgba: Uint8ClampedArray; size: number; timer: number }>();
  const giveUp = () => {
    worker?.terminate();
    worker = null;
    for (const w of asked.values()) {
      clearTimeout(w.timer);
      w.resolve(countTeethInRing(w.rgba, w.size));
    }
    asked.clear();
  };
  if (worker) {
    worker.onmessage = (e: MessageEvent<{ id: number; result: TeethResult | null }>) => {
      const w = asked.get(e.data.id);
      if (!w) return;
      clearTimeout(w.timer);
      asked.delete(e.data.id);
      w.resolve(e.data.result);
    };
    worker.onerror = giveUp;
    worker.onmessageerror = giveUp;
  }
  return {
    count(rgba: Uint8ClampedArray, size: number): Promise<TeethResult | null> {
      if (!worker) return Promise.resolve(countTeethInRing(rgba, size));
      const id = ++next;
      return new Promise((resolve) => {
        // A copy goes to the worker, so the page still has the pixels if it has to count itself.
        const copy = rgba.slice();
        asked.set(id, { resolve, rgba, size, timer: window.setTimeout(giveUp, ANSWER_MS) });
        worker!.postMessage({ id, rgba: copy, size }, [copy.buffer]);
      });
    },
    stop() {
      worker?.terminate();
      worker = null;
      for (const w of asked.values()) {
        clearTimeout(w.timer);
        w.resolve(null);
      }
      asked.clear();
    },
  };
}
