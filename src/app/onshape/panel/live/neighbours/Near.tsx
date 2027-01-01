"use client";

import { useEffect, useMemo, useState } from "react";
import { apart, bar, boxOf, gapText, IDENTITY, inverse, multiply, roomFor, ROUND_MM, type V } from "@/lib/panel/near";
import { fromOnshape, Layer, nearest } from "../overlay";
import type { Bridge } from "../useBridge";
import type { useNeighbours } from "./useNeighbours";

type Row = { id: string; mm: number; a: V; b: V; name: string; system: { name: string; color: string } };
const ROWS = 5;
const CANDIDATES = 80;
const TONE = { ok: "text-ok", warn: "text-warn", bad: "text-bad" } as const;

// "Near what you picked": the neighbours' parts closest to the part picked in Onshape, with the smallest gap to each.
// The picked part is read from Onshape as it is now (our kept one may be older than the change being made), and
// measured in a worker.
export function Near({ b, n }: { b: Bridge; n: ReturnType<typeof useNeighbours> }) {
  const { items, place, ask, tell } = b;
  const pick = items.length === 1 && items[0].key && items[0].from ? items[0] : null;
  const word = pick ? `${pick.key} ${pick.path?.join() ?? ""}` : null;
  const [found, setFound] = useState<{ word: string; rows: Row[]; done: boolean; error?: string } | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const { drawn, at, names } = n;
  const kind = place?.kind;

  useEffect(() => {
    if (!word || !pick || !drawn.length) return;
    let stop = () => {};
    let live = true;
    // A moment first: picking one part after another shouldn't ask Onshape about each.
    const t = setTimeout(async () => {
      try {
        const [shapes, copies] = await Promise.all([fromOnshape(ask, pick.from!, [pick.from!.partId]), kind === "assembly" ? ask("copies", {}) : null]);
        const mesh = shapes.get(pick.from!.partId);
        const place = copies ? copies.find((c) => c.path.join() === pick.path?.join())?.t : IDENTITY;
        if (!live) return;
        if (!mesh || !place) throw new Error("This part couldn't be measured.");
        // In the robot's frame, where the neighbours' places and boxes are.
        const back = at ? multiply(inverse(at), place) : place;
        const box = boxOf(mesh.positions, back);
        const close = drawn.flatMap((d) => ((mm) => (mm < ROUND_MM ? [{ d, mm }] : []))(apart(box, d.part.box))).sort((x, y) => x.mm - y.mm).slice(0, CANDIDATES);
        if (!close.length) return setFound({ word, rows: [], done: true });
        const here = (p: V): V => (at ? ([0, 1, 2].map((r) => at[r * 4] * p[0] + at[r * 4 + 1] * p[1] + at[r * 4 + 2] * p[2] + at[r * 4 + 3] * 1000) as V) : p);
        stop = nearest({ ...mesh, t: back }, close.map(({ d }, i) => ({ id: String(i), url: d.part.url, key: d.part.key, partId: d.part.partId, t: d.t })), ROWS, (list, done) => {
          const rows = list.map((x) => ({ id: x.id, mm: x.mm, a: here(x.a), b: here(x.b), name: names[close[Number(x.id)].d.part.k] ?? "A part with no name", system: close[Number(x.id)].d.part.system }));
          setFound({ word, rows, done });
        });
      } catch (e) {
        if (live) setFound({ word, rows: [], done: true, error: e instanceof Error ? e.message : "This part couldn't be measured." });
      }
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `word` is the pick; its point and view change without it
  }, [word, drawn, at, names, kind, ask]);

  const now = found && found.word === word ? found : null;
  const mark = now?.rows.find((r) => r.id === shown) ?? now?.rows[0] ?? null;
  // The gap itself, on the model.
  const [layer] = useState(() => new Layer(tell, "gap"));
  const eid = place?.eid;
  useEffect(() => {
    if (!mark || !eid || mark.mm < 0.05) return layer.clear();
    const id = `bar ${mark.a.join()} ${mark.b.join()}`;
    layer.draw(eid, [{ shape: id, t: IDENTITY, color: "#dc2626", alpha: 1, behind: 0.6 }], () => ({ id, ...bar(mark.a, mark.b) }));
  }, [mark, eid, layer]);
  useEffect(() => () => layer.clear(), [layer]);

  const look = (r: Row) => {
    setShown(r.id);
    void ask("look", { to: { at: [0, 1, 2].map((i) => (r.a[i] + r.b[i]) / 2) as V, half: Math.max(30, r.mm * 2) } }).catch(() => {});
  };
  const room = useMemo(() => new Map(now?.rows.map((r) => [r.id, roomFor([pick?.name, r.name], r.mm)]) ?? []), [now, pick?.name]);

  if (!drawn.length) return null;
  if (!pick) return <p className="text-xs text-muted">Pick a part to see what&apos;s near it.</p>;
  return (
    <div className="space-y-1">
      <p className="truncate text-xs text-muted">
        Near <b translate="no" className="text-fg-2">{pick.name?.replace(/ <\d+>$/, "")}</b>
      </p>
      {now?.error && <p className="text-xs text-bad">{now.error}</p>}
      {now && !now.error && !now.rows.length && now.done && <p className="text-xs">{`Nothing within ${ROUND_MM} mm in the systems shown.`}</p>}
      <ul>
        {now?.rows.map((r) => {
          const says = room.get(r.id);
          return (
            <li key={r.id}>
              <button onClick={() => look(r)} aria-pressed={mark?.id === r.id} className={`w-full rounded-md px-1.5 py-1 text-start hover:bg-raised ${mark?.id === r.id ? "bg-raised" : ""}`}>
                <span className="flex items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-sm" style={{ background: r.system.color }} />
                  <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">
                    {r.name}
                  </span>
                  <b className={`shrink-0 tabular-nums ${says ? TONE[says.level] : ""}`}>{gapText(r.mm)}</b>
                </span>
                {says && mark?.id === r.id && <span className={`block ps-4.5 text-xs ${TONE[says.level]}`}>{says.text}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {!now?.done && <p className="text-xs text-muted">Measuring…</p>}
      {!!now?.rows.length && now.done && <p className="text-xs text-subtle">Round faces are read to 0.5 mm. The rule is for parts that move.</p>}
    </div>
  );
}
