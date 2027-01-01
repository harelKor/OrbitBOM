"use client";

import { useEffect, useState } from "react";
import { circleOf } from "@/lib/panel/links";
import { makeTab, offersOf, sketchesOf, takeFrom, type Offer, type SketchOf } from "@/lib/panel/linksRun";
import { Close } from "../live/Close";
import { destOf, DestPick, firstDest, type Chosen } from "./DestPick";
import type { Part } from "./part";

// Another system's part or sketch to build on, as a small Derive of its own ("From 400: top plate"), at that system's last
// committed version (Harel, 2027-01-01). To see a system or keep clear of it, Neighbours needs no Derive.
export function TakeFrom({ b, call, links, run, busy, onClose }: Part & { onClose: () => void }) {
  const { doc, answer } = links;
  const systems = answer.sources.filter((s) => s.model === "final" && s.systemId && s.did !== doc.did).sort((x, y) => x.system.localeCompare(y.system, undefined, { numeric: true }));
  const [id, setId] = useState("");
  const [what, setWhat] = useState<"parts" | "sketches">("parts");
  const [chosen, setChosen] = useState<Chosen>(() => firstDest(doc, b.place?.eid));
  const [found, setFound] = useState<{ key: string; parts: Offer[]; sketches: SketchOf[] } | null>(null);
  const [error, setError] = useState<{ key: string; why: string } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [find, setFind] = useState("");
  const s = systems.find((x) => x.systemId === id);
  const circle = s ? circleOf(answer.edges, doc.did, s.did) : null;
  const key = s?.newest && !circle ? `${s.did}/${s.newest.vid}/${s.eid}/${what}` : null;

  useEffect(() => {
    if (!key) return;
    let live = true;
    const [did, vid, eid, kind] = key.split("/");
    (kind === "parts" ? offersOf(call, { did, vid, eid }).then((parts) => ({ key, parts, sketches: [] })) : sketchesOf(call, did, vid).then((sketches) => ({ key, parts: [], sketches })))
      .then((x) => live && setFound(x))
      .catch((e: Error) => live && setError({ key, why: e.message }));
    return () => {
      live = false;
    };
  }, [call, key]);

  const mine = found?.key === key ? found : null;
  const words = find.trim().toLowerCase();
  const rows = mine
    ? [
        ...mine.parts.map((p) => ({ k: `${p.did}:${p.eid}:${p.partId}`, name: p.name, side: p.off ? "drawn elsewhere" : "" })),
        ...mine.sketches.map((x) => ({ k: `${x.eid}:${x.id}`, name: x.name, side: x.tab })),
      ].filter((r) => r.name.toLowerCase().includes(words))
    : [];
  const to = destOf(doc, chosen);
  const off = mine?.parts.some((p) => p.off && picked.has(`${p.did}:${p.eid}:${p.partId}`));

  const take = () =>
    run(async (say) => {
      const from = `From ${s!.system}`;
      const tab = "eid" in to! ? to : { eid: (say(`Making the tab ${to!.name}`), await makeTab(call, doc, to!.name)), name: to!.name };
      const parts = mine!.parts.filter((p) => picked.has(`${p.did}:${p.eid}:${p.partId}`));
      // One Derive per tab they were drawn in, as Onshape takes from one at a time.
      for (const g of new Map(parts.map((p) => [`${p.did}:${p.vid}:${p.eid}`, p])).values()) {
        const of = parts.filter((p) => p.did === g.did && p.vid === g.vid && p.eid === g.eid);
        say(`Taking ${of.map((p) => p.name).join(", ")}`);
        await takeFrom(call, doc, tab, g, { ids: of.map((p) => p.partId) }, `${from}: ${of.slice(0, 2).map((p) => p.name).join(", ")}${of.length > 2 ? ` +${of.length - 2}` : ""}`);
      }
      for (const x of mine!.sketches.filter((y) => picked.has(`${y.eid}:${y.id}`))) {
        say(`Taking ${x.name}`);
        await takeFrom(call, doc, tab, { did: s!.did, vid: s!.newest!.vid, eid: x.eid }, { sketch: x.id }, `${from}: ${x.name}`);
      }
      const n = picked.size;
      setPicked(new Set());
      return { tone: "ok", lines: [`${n} taken from ${s!.system} into ${tab.name}.`] };
    });

  return (
    <div>
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <h2 className="flex-1 font-semibold">Take from another system</h2>
        <Close onClose={onClose} />
      </div>
      <div className="space-y-2 border-b border-line p-3">
        {!systems.length && <p className="text-muted">No other system of this robot is linked in OrbitParts.</p>}
        <div className="flex flex-wrap gap-1.5">
          {systems.map((x) => (
            <button
              key={x.systemId}
              onClick={() => (setId(x.systemId!), setPicked(new Set()))}
              disabled={!x.newest || busy}
              title={x.newest ? x.newest.name : "No committed version yet"}
              aria-pressed={x.systemId === id}
              translate="no"
              className={`btn h-9 px-2.5 text-xs active:scale-[0.98] ${x.systemId === id ? "border-accent text-accent" : ""}`}
            >
              {x.system}
            </button>
          ))}
        </div>
        {circle && (
          <p className="text-xs text-bad">
            This would go round in a circle: <b translate="no">{circle.map((d) => answer.names[d] ?? (d === doc.did ? doc.name : "another document")).join(" → ")}</b>. Each change would need the other first.
          </p>
        )}
        {key && (
          <>
            <DestPick doc={doc} value={chosen} onChange={setChosen} />
            <div className="flex gap-2">
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search" aria-label="Search" dir="auto" className="input min-w-0 flex-1" />
              {(["parts", "sketches"] as const).map((w) => (
                <button key={w} onClick={() => (setWhat(w), setPicked(new Set()))} aria-pressed={w === what} className={`btn min-h-9 text-xs active:scale-[0.98] ${w === what ? "border-accent text-accent" : ""}`}>
                  {w === "parts" ? "Parts" : "Sketches"}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      {key && (error?.key === key ? <p className="p-3 text-bad">{error.why}</p> : !mine ? <p className="p-3 text-muted">Reading…</p> : !rows.length && <p className="p-3 text-muted">Nothing here.</p>)}
      {key && (
        <ul>
          {rows.map((r) => (
            <li key={r.k}>
              <label className="flex min-h-8 items-center gap-2 px-3 text-xs hover:bg-raised pointer-coarse:min-h-10">
                <input
                  type="checkbox"
                  checked={picked.has(r.k)}
                  disabled={busy}
                  onChange={() =>
                    setPicked((old) => {
                      const n = new Set(old);
                      if (!n.delete(r.k)) n.add(r.k);
                      return n;
                    })
                  }
                />
                <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">
                  {r.name}
                </span>
                {r.side && <span className="max-w-36 shrink-0 truncate text-muted">{r.side}</span>}
              </label>
            </li>
          ))}
        </ul>
      )}
      {picked.size > 0 && key && (
        <div className="sticky bottom-0 space-y-2 border-t border-line bg-surface p-3">
          {off && <p className="text-xs text-warn">A part that&apos;s drawn elsewhere comes in where it was drawn, not where its assembly holds it.</p>}
          <button onClick={() => void take()} disabled={busy || !to} className="btn-primary min-h-10 w-full justify-center active:scale-[0.98]">
            <span className="truncate">
              Take {picked.size} into <span translate="no">{to?.name ?? "…"}</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
