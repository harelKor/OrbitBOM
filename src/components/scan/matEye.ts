// The page's side of Scan's mat worker (lib/scan/mat.worker.ts): each question answered as a promise. Null: it couldn't.
import type { Fitted } from "@/lib/scan/fit";
import type { LookSay, MatAsk, MatSay, PackedShape } from "@/lib/scan/matTalk";
import type { ShapeRow } from "@/lib/scan/parts";

type Ask<K extends MatAsk["kind"]> = Omit<Extract<MatAsk, { kind: K }>, "id">;

export function createMatEye() {
  let worker: Worker | null = null;
  let next = 0;
  const waiting = new Map<number, (m: MatSay | null) => void>();
  const stop = () => {
    worker?.terminate();
    worker = null;
    waiting.forEach((done) => done(null));
    waiting.clear();
  };
  try {
    worker = new Worker("/scan/mat.js");
    worker.onmessage = (e: MessageEvent<MatSay>) => {
      const m = e.data;
      if (m.kind === "failed") console.warn("Scan's mat:", m.why);
      waiting.get(m.id)?.(m.kind === "failed" ? null : m);
      waiting.delete(m.id);
    };
    worker.onerror = stop;
  } catch {
    // no worker: Scan goes on without the mat
  }
  const ask = <K extends "look" | "could" | "fit" | "read">(q: Ask<K>, move: Transferable[] = []) =>
    new Promise<Extract<MatSay, { kind: K }> | null>((done) => {
      if (!worker) return done(null);
      const id = ++next;
      waiting.set(id, (m) => done(m as Extract<MatSay, { kind: K }> | null));
      worker.postMessage({ ...q, id } as unknown as MatAsk, move);
    });
  return {
    works: () => !!worker,
    look: (rgba: Uint8ClampedArray, w: number, h: number, fine: boolean): Promise<LookSay | null> => ask<"look">({ kind: "look", rgba, w, h, fine }, [rgba.buffer]),
    index: (rows: ShapeRow[]) => worker?.postMessage({ kind: "index", rows } satisfies MatAsk),
    could: async (only: string[] | null): Promise<string[] | null> => (await ask<"could">({ kind: "could", only }))?.need ?? null,
    fit: async (meshes: { shape: string; mesh: string }[]): Promise<Fitted[] | null> => (await ask<"fit">({ kind: "fit", meshes }))?.fitted ?? null,
    // The shape of a part's meshes; "stopped": the worker is gone, null: this one can't be read.
    async read(meshes: { positions: ArrayLike<number>; indices: ArrayLike<number> }[]): Promise<PackedShape | null | "stopped"> {
      const m = await ask<"read">({ kind: "read", meshes });
      return m ? m.shape : worker ? null : "stopped";
    },
    stop,
  };
}
export type MatEye = ReturnType<typeof createMatEye>;
