"use client";

import { useEffect, useRef, useState } from "react";
import type { SceneTools, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { LoadFailed } from "@/components/dashboard/LoadFailed";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import type { AssemblyData } from "@/lib/data/assembly";
import { Player, ShotStage, StillShot } from "./ShotStage";
import { partOf, type StepView } from "./stepView";
import { usePageScroll } from "./usePageScroll";

// One picture of a step: the live 3D while it's the one being read, else its still. A tap makes it live.
export function StepPicture({
  data,
  view,
  shot,
  url,
  live,
  model,
  onLive,
  onReload,
  onTools,
}: {
  data: AssemblyData;
  view: StepView;
  shot: number;
  url: string | null;
  live: boolean;
  model: ViewerModel | null | undefined;
  onLive: () => void;
  onReload?: () => void; // set when the model couldn't be fetched
  onTools: (t: SceneTools | null) => void;
}) {
  const scene = view.scenes[shot];
  if (!scene) return null;
  if (view.shown && live) return <Live data={data} view={view} shot={shot} url={url} onTools={onTools} />;
  return (
    <>
      {url && <StillShot url={url} scene={scene} />}
      {onReload && !url ? (
        <div className="absolute inset-0 flex items-center justify-center bg-surface p-6">
          <LoadFailed onRetry={onReload} />
        </div>
      ) : view.shown ? (
        <button type="button" className="absolute inset-0 flex items-center justify-center text-sm text-[#555b6b]" onClick={onLive} aria-label="Show this step in 3D">
          {!url && <span>Tap to show in 3D</span>}
        </button>
      ) : (
        !url && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-[#555b6b]">{model === null ? "No 3D model yet" : "Loading the 3D view…"}</p>
      )}
    </>
  );
}

function Live({ data, view, shot, url, onTools }: { data: AssemblyData; view: StepView; shot: number; url: string | null; onTools: (t: SceneTools | null) => void }) {
  const [tools, setTools] = useState<SceneTools | null>(null);
  const [loaded, setLoaded] = useState(false);
  const scene = view.scenes[shot];
  const box = useRef<HTMLDivElement>(null);
  usePageScroll(box);
  useEffect(() => {
    if (!tools) return;
    let off = false;
    void tools.whenLoaded().then(() => !off && setLoaded(true));
    onTools(tools);
    return () => {
      off = true;
      onTools(null);
    };
  }, [tools, onTools]);
  // A part tapped in the step's 3D opens its window (Harel, 2026-11-11).
  const open = (key: string | null) => {
    const p = key ? partOf(data, key) : undefined;
    if (p) void openPartWindow(p.id);
  };
  // A finger up or down scrolls on, sideways turns it.
  return (
    <div ref={box} className="absolute inset-0 [&_canvas]:[touch-action:pan-y]!">
      <ShotStage model={view.shown!} colors={view.colors} names={view.names} scene={scene} onPick={open} onTools={setTools} />
      {/* Its still stays until the parts are in, so waking up doesn't blink. */}
      {!loaded && url && <StillShot url={url} scene={scene} />}
      {scene.moves.length > 0 && <Player key={scene.id} tools={loaded ? tools : null} scene={scene} className="absolute inset-x-2 bottom-2 z-10 rounded-md bg-surface/90 pr-3" />}
    </div>
  );
}
