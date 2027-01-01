"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { ViewCube } from "@/components/viewer/ViewCube";
import type { WiringLines } from "@/lib/wiring/types";
import { useWiring } from "./context";
import { Channel } from "./rows";
import { readModel } from "./readModel";
import type { Look, Shown, WiringScene } from "./scene";

const KEYS: [string, string][] = [
  ["Right drag", "Rotate, about the point you start on"],
  ["Middle drag, Ctrl+right drag", "Move"],
  ["Wheel", "Zoom at the pointer"],
  ["Click", "Show one cable; empty space clears"],
  ["F", "Fit"],
  ["Z / Shift+Z", "Zoom out / in"],
  ["Shift+1 … 7", "Front, back, left, right, top, bottom, isometric"],
  ["← → ↑ ↓", "Turn the view 15° (Shift: 90°, Ctrl: 5°)"],
  ["Ctrl+Shift+← → ↑ ↓", "Move the view"],
  ["Y", "Hide the part under the mouse"],
  ["Shift+Y", "Bring a hidden part back"],
  ["?", "This list"],
];
// How the robot round the wires is drawn. "Low": without the systems over the chassis.
const LOOKS: { id: string; label: string; look: Look; upper: boolean }[] = [
  { id: "see", label: "See-through", look: "see", upper: true },
  { id: "see-low", label: "See-through, chassis only", look: "see", upper: false },
  { id: "solid-low", label: "Solid, chassis only", look: "solid", upper: false },
  { id: "solid", label: "Solid", look: "solid", upper: true },
  { id: "wires", label: "Wires only", look: "wires", upper: true },
];

// Where the 3D reads its two files: the wires, and the robot round them.
export type WiringSource = { lines: string; id: string | null };

// `step`: only that step's cables; null = all. `move`: a new value sends the camera to the step, or to the top view.
export function Robot3D({ source, step, move, onScene }: { source: WiringSource; step: number | null; move: number; onScene: (s: WiringScene | null) => void }) {
  const { data, picked, pick, toStep } = useWiring();
  const host = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<WiringScene | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [part, setPart] = useState(0);
  const [tries, setTries] = useState(0);
  const [lookId, setLook] = useState("see");
  const [lifted, setLifted] = useState<Record<number, number>>({});

  // What a tap in the 3D picks, read when it happens.
  const tapped = useRef<(p: { box?: string; cable?: string } | null) => void>(() => {});
  useEffect(() => {
    tapped.current = (p) => {
      if (p?.box) pick({ box: p.box, cables: data.cables.filter((c) => c.from === p.box || c.to === p.box).map((c) => c.id) });
      else if (p?.cable) pick({ cables: [p.cable] });
      else if (picked) pick(null);
    };
  });

  const { lines, id } = source;
  useEffect(() => {
    let gone = false;
    let made: WiringScene | null = null;
    void (async () => {
      try {
        const res = await fetch(lines);
        if (!res.ok) throw new Error(`wires ${res.status}`);
        const body = (await res.json()) as { lines: WiringLines; model: string | null };
        if (!body.model) throw new Error("no 3D file");
        const [bin, { createWiring }] = await Promise.all([readModel(body.model, id, (p) => !gone && setPart(p)), import("./scene")]);
        if (gone || !host.current) return;
        made = createWiring(host.current, bin, data, body.lines, { pick: (p) => tapped.current(p), lost: () => setState("failed") });
        if (location.hostname === "localhost") (window as unknown as { wiring: WiringScene }).wiring = made;
        setScene(made);
        onScene(made);
        setState("ready");
      } catch (err) {
        console.error("The wiring's 3D didn't load", err);
        if (!gone) setState("failed");
      }
    })();
    return () => {
      gone = true;
      onScene(null);
      setScene(null);
      made?.dispose();
    };
  }, [lines, id, data, onScene, tries]);

  const look = LOOKS.find((l) => l.id === lookId)!;
  const shown: Shown = { step, pick: picked, look: look.look, upper: look.upper };
  const last = useRef(shown);
  useEffect(() => {
    last.current = { step, pick: picked, look: look.look, upper: look.upper };
    scene?.show(last.current);
  }, [scene, step, picked, look]);

  // The camera goes where the step is, or straight above the robot.
  useEffect(() => {
    if (!scene) return;
    if (last.current.step === null) scene.top();
    else scene.go(data.steps[last.current.step].v);
  }, [scene, move, data]);

  const s = step === null ? null : data.steps[step];
  const open = data.joints.map((j, i) => ({ j, i })).filter(({ j }) => !s || s.swing === j.name || !!s.all);
  // Where each joint stands. One this step doesn't move is at rest.
  const at = data.joints.map((j, i) => (open.some((o) => o.i === i) ? (lifted[i] ?? j.from) : j.from)).join();
  useEffect(() => {
    if (scene && at) at.split(",").forEach((v, i) => scene.lift(i, Number(v)));
  }, [scene, at]);

  const cable = picked && !picked.box && picked.cables.length === 1 ? data.cables.find((c) => c.id === picked.cables[0]) : null;
  const card = "rounded-lg border border-line bg-surface/95 shadow-sm backdrop-blur";
  return (
    <div className="relative h-full min-h-0 w-full overflow-hidden bg-[#e4e7ec]">
      <div ref={host} className="absolute inset-0 touch-none" />
      {scene && <ViewCube tools={scene.tools} basic={KEYS} />}
      {state === "ready" && (
        <div className="pointer-events-none absolute top-3 left-3 flex gap-1.5 *:pointer-events-auto">
          <select className="input h-9 w-32 px-2 text-xs sm:w-auto" aria-label="How the robot is drawn" value={lookId} onChange={(e) => setLook(e.target.value)}>
            {LOOKS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
          <select
            className="input h-9 w-32 px-2 text-xs sm:w-auto"
            aria-label="Go to"
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === "top") scene?.top();
              else if (v === "fit") scene?.whole();
              else {
                const [, to, along, wide] = data.views[Number(v)];
                scene?.go([to, along, wide]);
              }
            }}
          >
            <option value="" disabled>
              Go to…
            </option>
            <option value="top">From above</option>
            <option value="fit">Whole robot</option>
            {data.views.map(([name], i) => (
              <option key={name} value={i} translate="no">
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-end gap-2 *:pointer-events-auto">
        {picked && (
          <div className={`flex min-h-11 max-w-full items-center gap-2 py-1 pr-1 pl-3 text-sm ${card}`}>
            {cable?.ch !== undefined && <Channel n={cable.ch} />}
            <span className="min-w-0 truncate font-semibold text-fg" translate="no">
              {cable?.name ?? picked.box}
            </span>
            {cable && step !== cable.step && (
              <button type="button" className="btn h-9 px-2.5 text-xs whitespace-nowrap" onClick={() => toStep(cable.step)}>
                {`Step ${cable.step + 1}`}
              </button>
            )}
            <button type="button" className="press flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-fg" aria-label="Show all the cables" onClick={() => pick(null)}>
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
        )}
        {scene &&
          open.map(({ j, i }) => (
            <label key={j.name} className={`${s?.swing === j.name ? "" : "max-lg:hidden"} flex min-h-11 items-center gap-3 px-3 text-xs text-fg-2 ${card}`}>
              <span translate="no">{j.say ?? j.name}</span>
              <input
                type="range"
                className="w-28 accent-accent pointer-coarse:h-9"
                min={j.from}
                max={j.to}
                value={lifted[i] ?? j.from}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setLifted((l) => ({ ...l, [i]: v }));
                }}
              />
              <span className="w-9 text-right tabular-nums">{`${Math.round(lifted[i] ?? j.from)}${j.unit}`}</span>
            </label>
          ))}
      </div>
      {state !== "ready" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-[#44546a]">
          {state === "loading" ? (
            <>
              <span>Loading the robot…</span>
              <span className="h-1.5 w-48 overflow-hidden rounded-full bg-black/10">
                <span className="block h-full rounded-full bg-accent transition-[width] duration-150" style={{ width: `${Math.round(part * 100)}%` }} />
              </span>
            </>
          ) : (
            <>
              <span>The 3D view couldn&apos;t load. The lists still work.</span>
              <button
                type="button"
                className="btn h-11 px-4"
                onClick={() => {
                  setPart(0);
                  setState("loading");
                  setTries((n) => n + 1);
                }}
              >
                Try again
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
