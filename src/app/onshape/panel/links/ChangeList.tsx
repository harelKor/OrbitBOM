"use client";

import { useEffect, useState } from "react";
import type { DrawItem, DrawShape } from "@/lib/panel/bridge";
import { meshOf } from "@/lib/panel/linksRun";
import type { Bridge } from "../live/useBridge";
import { inTheShop, startedRow, WHAT, type Change } from "./changes";
import type { Part } from "./part";
import type { Seen } from "./Sources";
import type { Source } from "./useLinks";

const LAYER = "links";
const TONE: Record<Change["what"], string> = { shape: "text-warn", moved: "text-info", removed: "text-bad", added: "text-ok", renamed: "text-muted", material: "text-warn" };
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// The open tab's parts with these names: to pick them, and where they stand.
async function here(b: Bridge, names: Set<string>) {
  const plain = (n: string) => n.replace(/\s*<\d+>$/, "");
  if (b.place?.kind === "partstudio") return (await b.ask("parts")).filter((p) => names.has(p.name)).map((p) => ({ name: p.name, key: `${b.place!.did}:${b.place!.eid}:${p.partId}`, t: IDENTITY }));
  if (b.place?.kind === "assembly") return (await b.ask("copies", {})).filter((c) => names.has(plain(c.name))).map((c) => ({ name: plain(c.name), key: c.key, t: c.t }));
  return [];
}

// What a newer version of a source changes, the parts taken here first. A press shows a part on Onshape's model: picked,
// with its new shape drawn over it.
export function ChangeList({ b, call, source, seen }: Pick<Part, "b" | "call"> & { source: Source; seen: Seen }) {
  const [on, setOn] = useState<Change | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const { tell } = b;
  const taken = seen.changes.filter((c) => c.tabs.length);
  const rest = seen.changes.filter((c) => !c.tabs.length);

  const clear = () => tell({ type: "draw", layer: LAYER, eid: "", shapes: [], items: [] });
  useEffect(() => () => tell({ type: "draw", layer: LAYER, eid: "", shapes: [], items: [] }), [tell]);

  const pickAll = async () => {
    clear();
    setOn(null);
    try {
      const found = await here(b, new Set(taken.flatMap((c) => [c.name, c.was ?? c.name])));
      await b.ask("select", { items: found.map((x) => ({ key: x.key })) });
      setSaid(found.length ? `${new Set(found.map((x) => x.key)).size} picked on the model.` : "None of them is in the open tab.");
    } catch (e) {
      setSaid(e instanceof Error ? e.message : "Onshape didn't answer.");
    }
  };
  const show = async (c: Change) => {
    clear();
    if (c === on) return setOn(null);
    setOn(c);
    setSaid("Reading its new shape…");
    try {
      const at = await here(b, new Set([c.name, c.was ?? c.name]));
      if (at.length) await b.ask("select", { items: [{ key: at[0].key }] });
      if (!c.newId || c.what === "renamed" || c.what === "material") return setSaid(at.length ? null : "It isn't in the open tab.");
      const mesh = await meshOf(call, { did: source.did, vid: source.at.newest!.id, eid: c.srcEid }, c.newId);
      const shape: DrawShape = { id: `${source.at.newest!.id}:${c.newId}`, ...mesh };
      // A Derive comes in where the part was drawn, which is the robot's own frame: a part that isn't in this tab is drawn there too.
      const items: DrawItem[] = (at.length ? at : [{ t: IDENTITY }]).map((x) => ({ shape: shape.id, t: x.t, color: c.what === "added" ? "#22c55e" : "#f97316", alpha: 0.55 }));
      tell({ type: "draw", layer: LAYER, eid: b.place?.eid ?? "", shapes: [shape], items });
      setSaid(at.length ? "Orange: how it will be." : "Not in the open tab. Drawn where it will be.");
    } catch (e) {
      setSaid(e instanceof Error ? e.message : "Onshape didn't answer.");
    }
  };

  const row = (c: Change) => {
    const shop = c.tabs.length ? startedRow(seen.rows.get(c.was && c.what === "renamed" ? c.was : c.name)) : undefined;
    return (
      <li key={`${c.srcEid}${c.newId}${c.oldId}`}>
        <button onClick={() => void show(c)} aria-pressed={c === on} className={`w-full rounded-md px-1.5 py-1 text-start hover:bg-raised pointer-coarse:min-h-9 ${c === on ? "bg-raised" : ""}`}>
          <span className="flex gap-2">
            <b translate="no" dir="auto" className="min-w-0 flex-1 truncate">
              {c.name}
            </b>
            <span className={`shrink-0 tabular-nums ${TONE[c.what]}`}>{WHAT[c.what](c)}</span>
          </span>
          {shop && <span className="block text-warn">{inTheShop(shop)}</span>}
        </button>
      </li>
    );
  };
  return (
    <div className="space-y-1.5 rounded-md border border-line p-2 text-xs">
      <div className="flex items-center gap-2">
        <b className="min-w-0 flex-1">{taken.length ? `${taken.length} of your parts change` : "None of your parts change"}</b>
        {taken.length > 0 && (
          <button onClick={() => void pickAll()} className="btn h-7 px-2 text-xs active:scale-[0.98]">
            Show on the model
          </button>
        )}
      </div>
      {said && <p className="text-muted">{said}</p>}
      {taken.length > 0 && <ul className="max-h-72 overflow-y-auto">{taken.map(row)}</ul>}
      {rest.length > 0 && (
        <details>
          <summary className="cursor-pointer text-muted">{rest.length} more changed that you don&apos;t take</summary>
          <ul className="max-h-60 overflow-y-auto">{rest.map(row)}</ul>
        </details>
      )}
      {seen.unread > 0 && <p className="text-bad">{seen.unread} of its tabs couldn&apos;t be compared.</p>}
    </div>
  );
}
