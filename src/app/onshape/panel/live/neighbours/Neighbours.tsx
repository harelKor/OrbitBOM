"use client";

import { useState } from "react";
import { LocalTime } from "@/components/ui/LocalTime";
import { Close } from "../Close";
import type { StripProps } from "../strip";
import { Near } from "./Near";
import { SolidLine, SolidList } from "./Solid";
import { useChoice, useNeighbours } from "./useNeighbours";
import { useSolid } from "./useSolid";

const WEEK = 7 * 24 * 3600_000;

// Neighbours (Harel, 2027-01-01): the robot's other systems drawn half see-through round the open one, in Onshape's own
// view. Nothing is added to the document. Closed, they stay, and one line in the strip says so. Solid (2027-01-02): in a
// Part Studio they can be the real parts instead, kept in the document.
export function Neighbours({ b, live, open, onClose }: StripProps & { open: boolean; onClose: () => void }) {
  const [more, setMore] = useState(false); // opened from its own line in the strip
  const wide = open || more;
  const [{ solid: strong }] = useChoice(live?.robot?.id ?? null);
  const solid = useSolid(b, live, wide, strong);
  const n = useNeighbours(b, live, wide, solid.shown);
  const [wantSolid, setWantSolid] = useState(false); // pressed, and none are in yet
  const real = solid.can && (solid.shown || wantSolid);
  const [now] = useState(() => Date.now());

  // Opening the list shows them at once: that's what it was pressed for.
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen && (!open || n.can)) {
    setWasOpen(open);
    if (open && !n.choice.shown) n.change({ shown: true });
  }

  const close = () => {
    setMore(false);
    if (open) onClose();
  };
  if (solid.busy) return <SolidLine solid={solid} onOpen={() => {}} />; // through Onshape's other tab and back
  if (!n.can) return null;
  const on = n.systems.filter((s) => n.on.has(s.id));
  if (!wide) {
    if (solid.error || solid.shown) return <SolidLine solid={solid} onOpen={() => setMore(true)} />;
    if (!n.choice.shown || n.lost || (!on.length && !n.state)) return null;
    return (
      <div className="flex min-h-8 items-center gap-2 border-b border-line bg-info/10 ps-3 pe-1.5 text-xs">
        <button onClick={() => setMore(true)} className="min-w-0 flex-1 truncate py-1.5 text-start hover:underline" title="Choose the neighbours">
          {n.state ? <span className={n.state.bad ? "text-bad" : "text-muted"}>{n.state.text}</span> : <b>{on.length === 1 ? "1 neighbour shown" : `${on.length} neighbours shown`}</b>}
        </button>
        <button onClick={() => n.change({ shown: false })} className="btn h-7 shrink-0 px-2 text-xs active:scale-[0.98]">
          Hide
        </button>
      </div>
    );
  }

  const all = on.length === n.systems.length;
  const toggle = (id: string) => n.change({ shown: true, on: n.systems.map((s) => s.id).filter((x) => (x === id ? !n.on.has(x) : n.on.has(x))) });
  return (
    <div className="space-y-2 border-b border-line p-3">
      <div className="flex items-center gap-2">
        <b>Neighbours</b>
        {n.systems.length > 1 && !real && (
          <button onClick={() => n.change({ shown: true, on: all ? [] : null })} className="btn h-7 px-2 text-xs active:scale-[0.98]">
            {all ? "None" : "All"}
          </button>
        )}
        <Close onClose={close} />
      </div>
      {solid.can && !n.noModel && (
        <div className="grid grid-cols-2 gap-1">
          {[
            { label: "See-through", lit: !real, press: () => (setWantSolid(false), solid.shown && void solid.show(false)) },
            { label: "Solid", lit: real, press: () => (setWantSolid(true), solid.context && !solid.shown && void solid.show(true)) },
          ].map((x) => (
            <button key={x.label} onClick={x.press} disabled={!!solid.busy} aria-pressed={x.lit} className={`btn h-8 justify-center text-xs active:scale-[0.98] ${x.lit ? "border-accent text-accent" : ""}`}>
              {x.label}
            </button>
          ))}
        </div>
      )}
      {solid.can && solid.error && <p className="text-xs text-bad">{solid.error}</p>}
      {n.state && <p className={`text-xs ${n.state.bad ? "text-bad" : "text-muted"}`}>{n.state.text}</p>}
      {n.noModel ? (
        <p className="text-xs text-muted">This robot has no 3D in OrbitParts yet. It gets one with a system&apos;s first Update CAD.</p>
      ) : n.lost ? (
        <p className="text-xs text-muted">This tab&apos;s parts don&apos;t sit in one place in the robot, so nothing can be drawn round them here. Open the system&apos;s assembly.</p>
      ) : !n.state && !n.systems.length ? (
        <p className="text-xs text-muted">The robot has no other system in its 3D yet.</p>
      ) : null}
      {real && !n.noModel && n.systems.length > 0 && <SolidList key={live?.link?.systemId ?? ""} n={n} solid={solid} />}
      {!real && !n.lost && n.systems.length > 0 && (
        <>
          <ul className="max-h-52 overflow-y-auto">
            {n.systems.map((s) => (
              <li key={s.id}>
                <label className="flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-1 hover:bg-raised">
                  <input type="checkbox" className="size-4 shrink-0" checked={n.on.has(s.id)} onChange={() => toggle(s.id)} />
                  <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">
                    {s.name}
                  </span>
                  {/* What's drawn is the last Update CAD, not somebody's work of today. */}
                  <span className={`shrink-0 text-xs tabular-nums ${s.at && now - Date.parse(s.at) > WEEK ? "text-warn" : "text-muted"}`} title="The version drawn: the system's last Update CAD">
                    {s.label ? <span translate="no">{s.label}</span> : <span>No version</span>}
                    {s.at && (
                      <>
                        {" · "}
                        <LocalTime at={s.at} style="ago" />
                      </>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <label className="flex items-center gap-2 text-xs text-muted">
            See-through
            <input type="range" min={0.1} max={1} step={0.05} value={n.choice.strength} onChange={(e) => n.change({ strength: Number(e.target.value) })} className="min-w-0 flex-1 accent-[var(--color-accent)]" aria-label="How strong the neighbours are drawn" />
            Solid
          </label>
          {n.failed > 0 && <p className="text-xs text-warn">{n.failed === 1 ? "1 file couldn't be read, so some parts are missing." : `${n.failed} files couldn't be read, so some parts are missing.`}</p>}
          {n.light && <p className="text-xs text-muted">That&apos;s a lot to draw, so screws and other small parts are left out. If turning is slow, show fewer systems.</p>}
          <Near b={b} n={n} />
        </>
      )}
    </div>
  );
}
