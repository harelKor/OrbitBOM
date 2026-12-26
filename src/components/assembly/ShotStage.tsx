"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { SceneTools, ViewerMode, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { textWidth, LABEL_PX } from "@/components/viewer/shots";
import { Icon } from "@/components/ui/Icon";
import { useStoredChoice } from "@/components/ui/useStoredChoice";
import { marksOf, projector, type Marks, type Scene } from "@/lib/assembly/guide";
import { ShotMarks } from "./ShotMarks";
import { StepCanvas } from "./StepCanvas";

const NONE: Marks = { arrows: [], labels: [] };

const still = () => () => {}; // a device's memory doesn't change

// Live 3D, or still pictures with arrows: picked per device, stills from the start on one with
// little memory (Harel, 2026-12-25: older phones must stay usable).
export function usePictures(): [boolean, (on: boolean) => void] {
  const [saved, save] = useStoredChoice("orbitparts.assembly.pictures", ["3d", "stills", "auto"] as const, "auto");
  const weak = useSyncExternalStore(still, () => ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 3, () => false);
  return [saved === "stills" || (saved === "auto" && weak), (on) => save(on ? "stills" : "3d")];
}
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// The labels and arrows of what the 3D shows now.
export function useMarks(tools: SceneTools | null, box: React.RefObject<HTMLDivElement | null>) {
  const [marks, setMarks] = useState<{ m: Marks; w: number; h: number }>({ m: NONE, w: 0, h: 0 });
  useEffect(
    () =>
      tools?.watchShot((m) =>
        setMarks((was) => (m.labels.length || m.arrows.length || was.m.labels.length || was.m.arrows.length ? { m, w: box.current?.clientWidth ?? 0, h: box.current?.clientHeight ?? 0 } : was)),
      ),
    [tools, box],
  );
  return marks;
}

// The live 3D with one picture of a step on it. `scene` null: the model as it is.
export function ShotStage({
  model,
  colors,
  mode,
  names,
  scene,
  onPick,
  onTools,
}: {
  model: ViewerModel;
  colors: Map<string, string>;
  mode?: ViewerMode;
  names?: Map<string, string>;
  scene: Scene | null;
  onPick?: (key: string | null) => void;
  onTools?: (t: SceneTools | null) => void;
}) {
  const [tools, setTools] = useState<SceneTools | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const marks = useMarks(tools, box);
  const take = useCallback(
    (t: SceneTools | null) => {
      setTools(t);
      onTools?.(t);
    },
    [onTools],
  );
  // A new picture moves the camera; the same one with other words or parts leaves it.
  const seen = useRef<{ id: string; tools: SceneTools } | null>(null);
  useEffect(() => {
    if (!tools) return;
    const id = scene ? `${scene.id}|${JSON.stringify(scene.camera)}` : "";
    const fresh = seen.current?.tools !== tools || seen.current.id !== id;
    const first = seen.current?.tools !== tools;
    seen.current = { id, tools };
    if (scene) tools.shot(scene, { time: scene.moves.length ? (calm() ? "still" : 0) : 1, move: fresh, animate: !first });
    else {
      tools.shot(null);
      if (!first) tools.view("fit");
    }
  }, [tools, scene]);
  return (
    <div ref={box} className="absolute inset-0">
      <StepCanvas model={model} colors={colors} mode={mode} names={names} cube={false} onPick={onPick} onTools={take} />
      <ShotMarks marks={marks.m} w={marks.w} h={marks.h} />
    </div>
  );
}

const SECONDS = 2.4; // one part sliding in; each more in the same picture adds a second

// Plays a picture's movement; the slider moves the parts slowly by hand.
export function Player({ tools, scene, auto = true, className = "" }: { tools: SceneTools | null; scene: Scene; auto?: boolean; className?: string }) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const from = useRef(0);
  const moves = scene.moves.length;
  const play = useCallback(() => {
    from.current = 0;
    setT(0);
    setPlaying(true);
  }, []);
  // Each new picture plays once by itself, unless the device asks for no motion.
  useEffect(() => {
    if (!tools || !moves || !auto) return;
    const start = setTimeout(calm() ? () => setPlaying(false) : play, 0);
    return () => clearTimeout(start);
  }, [tools, scene, moves, play, auto]);
  useEffect(() => {
    if (!playing || !tools) return;
    const long = (SECONDS + moves - 1) * 1000;
    let frame = 0;
    let began = 0;
    const step = (now: number) => {
      began ||= now + 450; // a moment with the parts apart first
      const next = Math.min(1, Math.max(0, (now - began) / long));
      tools.shotTime(next);
      setT(next);
      if (next < 1) frame = requestAnimationFrame(step);
      else setPlaying(false);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, tools, moves]);
  if (!moves) return null;
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <button type="button" className="btn h-10 shrink-0 px-3" onClick={play} disabled={!tools}>
        <Icon name="play" className="h-4 w-4" /> Replay
      </button>
      <input
        type="range"
        min={0}
        max={1000}
        value={Math.round(t * 1000)}
        onChange={(e) => {
          setPlaying(false);
          const v = Number(e.target.value) / 1000;
          setT(v);
          tools?.shotTime(v);
        }}
        className="h-9 min-w-0 flex-1 accent-accent"
        aria-label="Move the parts slowly"
      />
    </div>
  );
}

// A picture with no 3D: its still, with the labels and arrows drawn over it.
export function StillShot({ url, scene, children }: { url: string; scene: Scene; children?: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current!;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const marks = useMemo(() => {
    if (!scene.camera || !size.w) return NONE;
    return marksOf(scene, "still", projector(scene.camera, size.w, size.h), size.w, size.h, LABEL_PX, (x) => textWidth(x));
  }, [scene, size]);
  return (
    <div ref={box} className="absolute inset-0 bg-[#f4f5f8]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" className="h-full w-full object-contain" />
      <ShotMarks marks={marks} {...size} />
      {children}
    </div>
  );
}
