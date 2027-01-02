"use client";

import { useState } from "react";
import { aroundNow, canBeSolid, isNothing, MANY_PARTS, planOf, wantedOf } from "@/lib/panel/solid";
import { canUpdate } from "@/lib/panel/wholeRobot";
import type { Choice, useNeighbours } from "./useNeighbours";
import type { useSolid } from "./useSolid";

type Props = { n: ReturnType<typeof useNeighbours>; solid: ReturnType<typeof useSolid> };

// The list of the Neighbours window once Solid is pressed: ticks wait for the button, as each change goes to Onshape.
export function SolidList({ n, solid }: Props) {
  const { rows, context, ready } = solid;
  const [ticks, setTicks] = useState<ReadonlySet<string> | null>(null);
  const [sure, setSure] = useState<{ names: string[]; all: boolean; go: () => void } | null>(null); // features that stand on what goes
  const list = n.systems.map((s) => ({ s, row: rows.find((r) => s.ids.includes(r.system.id)) }));
  const first = new Set(context ? Object.keys(aroundNow(rows)) : list.flatMap(({ s, row }) => (row && canBeSolid(row.system) && n.on.has(s.id) ? [row.system.id] : [])));
  const on = ticks ?? first;
  const mine = list.flatMap(({ row }) => row ?? []);
  const want = wantedOf(mine, on);
  const plan = planOf(mine, want);
  const parts = list.reduce((sum, { s, row }) => sum + (row && on.has(row.system.id) ? (n.counts.get(s.id) ?? 0) : 0), 0);

  // Ones that go may have a member's feature standing on their edges: asked first, by name. With the context gone
  // Onshape keeps the last edge it had; with one system taken out of the rest the feature fails (tried 2027-01-02).
  const taking = async (all: boolean, go: () => void) => {
    const names = await solid.usedBy().catch(() => []);
    if (names.length) setSure({ names, all, go });
    else go();
  };
  const set = () => void solid.set(on, n.at).then((ok) => ok && setTicks(null));
  const press = (id: string) => {
    setSure(null);
    setTicks(new Set(on.has(id) ? [...on].filter((x) => x !== id) : [...on, id]));
  };
  const none = !on.size;

  return (
    <>
      {!context && <p className="text-xs text-muted">Puts the real parts of these systems around this tab: sketch on them, measure to them, use their edges. They stay, for everyone who opens this tab.</p>}
      <ul className="max-h-52 overflow-y-auto">
        {list.map(({ s, row }) => {
          const can = !!row && (canBeSolid(row.system) || row.copies.length > 0);
          const older = !!row?.copies.length && canUpdate(row);
          return (
            <li key={s.id}>
              <label className={`flex min-h-8 items-center gap-2 rounded-md px-1 ${can ? "cursor-pointer hover:bg-raised" : "text-muted"}`}>
                <input type="checkbox" className="size-4 shrink-0" disabled={!can || !ready} checked={!!row && on.has(row.system.id)} onChange={() => row && press(row.system.id)} />
                <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">
                  {s.name}
                </span>
                <span className={`shrink-0 text-xs tabular-nums ${older ? "text-warn" : "text-muted"}`}>
                  {!ready ? "" : !can ? "No Update CAD yet" : older ? <span translate="no">{`${row.at ?? "Older"} → ${row.system.newest!.label}`}</span> : <span translate="no">{row!.at ?? row!.system.newest?.label}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {parts > MANY_PARTS && <p className="text-xs text-warn">About {parts} parts. Onshape turns slower with that many, so tick only the ones you need.</p>}
      {context && (
        <label className="flex items-center gap-2 text-xs text-muted">
          See-through
          <input type="range" min={0.1} max={1} step={0.05} value={n.choice.solid} onChange={(e) => n.change({ solid: Number(e.target.value) } satisfies Partial<Choice>)} className="min-w-0 flex-1 accent-[var(--color-accent)]" aria-label="How strong the systems are drawn" />
          Solid
        </label>
      )}
      {sure ? (
        <div className="space-y-2 rounded-md bg-warn/10 p-2 text-xs">
          <p>
            <b translate="no">{sure.names.slice(0, 3).join(", ")}</b>
            {sure.names.length > 3 && ` and ${sure.names.length - 3} more`} {sure.names.length === 1 ? "uses" : "use"} an edge or face from around this tab. {sure.all ? `${sure.names.length === 1 ? "It stops" : "They stop"} following it. Check ${sure.names.length === 1 ? "it" : "them"} after.` : `If it's from a system you take out, ${sure.names.length === 1 ? "it turns" : "they turn"} red.`}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => {
                setSure(null);
                sure.go();
              }}
              className="btn h-8 px-2.5 text-xs active:scale-[0.98]"
            >
              Go on
            </button>
            <button onClick={() => setSure(null)} className="btn h-8 px-2.5 text-xs active:scale-[0.98]">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          {(!context || !isNothing(plan)) && !(context && none) && (
            <button disabled={!ready || none || !n.placed} onClick={() => (plan.remove.length ? void taking(false, set) : set())} className="btn btn-primary h-8 flex-1 justify-center text-xs active:scale-[0.98]">
              {!context ? "Make them solid" : plan.insert.length || plan.remove.length ? "Change" : "Update"}
            </button>
          )}
          {context && (
            <button disabled={!ready} onClick={() => void taking(true, () => void solid.remove().then((ok) => ok && setTicks(null)))} className="btn h-8 px-2.5 text-xs active:scale-[0.98]">
              Remove all
            </button>
          )}
        </div>
      )}
    </>
  );
}

// The strip's line while the window is closed: what's in, and what has newer CAD.
export function SolidLine({ solid, onOpen }: { solid: Props["solid"]; onOpen: () => void }) {
  const { busy, error, shown, rows, newer } = solid;
  if (busy || error)
    return (
      <div className={`flex min-h-8 items-center gap-2 border-b border-line ps-3 pe-1.5 text-xs ${error ? "text-bad" : "bg-info/10"}`}>
        <span className="min-w-0 flex-1 py-1.5">{busy ? `${busy}…` : error}</span>
        {error && (
          <button onClick={solid.clear} className="btn h-7 shrink-0 px-2 text-xs active:scale-[0.98]">
            OK
          </button>
        )}
      </div>
    );
  if (!shown) return null;
  const n = rows.filter((r) => r.copies.length > 0).length;
  return (
    <div className="flex min-h-8 items-center gap-1.5 border-b border-line bg-info/10 ps-3 pe-1.5 text-xs">
      <button onClick={onOpen} className="min-w-0 flex-1 truncate py-1.5 text-start hover:underline" title="Choose the systems">
        {newer.length ? (
          <span>
            <b translate="no">{newer.length === 1 ? newer[0].system.name : newer.length}</b> {newer.length === 1 ? "has newer CAD" : "systems have newer CAD"}
          </span>
        ) : (
          <b>{!n ? "Systems around" : n === 1 ? "1 solid system" : `${n} solid systems`}</b>
        )}
      </button>
      {newer.length > 0 && (
        <button onClick={() => void solid.update()} className="btn btn-primary h-7 shrink-0 px-2 text-xs active:scale-[0.98]">
          Update
        </button>
      )}
      <button onClick={() => void solid.show(false)} className="btn h-7 shrink-0 px-2 text-xs active:scale-[0.98]" title="Hide them, for everyone in this tab">
        Hide
      </button>
    </div>
  );
}
