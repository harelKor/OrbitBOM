"use client";

import type { SceneTools, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { LoadFailed } from "@/components/dashboard/LoadFailed";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import type { AssemblyData } from "@/lib/data/assembly";
import { ShotStage, StillShot } from "./ShotStage";
import { partOf, type StepView } from "./stepView";

// One picture of a step: the live 3D, or its still where pictures are asked for or the 3D isn't there.
export function StepPicture({
  data,
  view,
  shot,
  url,
  pictures,
  model,
  onLive,
  onReload,
  onTools,
}: {
  data: AssemblyData;
  view: StepView;
  shot: number;
  url: string | null;
  pictures: boolean;
  model: ViewerModel | null | undefined;
  onLive: () => void;
  onReload?: () => void; // set when the model couldn't be fetched
  onTools: (t: SceneTools | null) => void;
}) {
  const scene = view.scenes[shot];
  if (!scene) return null;
  // A part tapped in the step's 3D opens its window (Harel, 2026-11-11).
  const open = (key: string | null) => {
    const p = key ? partOf(data, key) : undefined;
    if (p) void openPartWindow(p.id);
  };
  if (view.shown && !pictures) return <ShotStage model={view.shown} colors={view.colors} names={view.names} scene={scene} onPick={open} onTools={onTools} />;
  if (url) return <StillShot url={url} scene={scene} />;
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted">
      {onReload ? (
        <LoadFailed onRetry={onReload} />
      ) : view.shown ? (
        <button type="button" className="btn h-10 px-4" onClick={onLive}>
          Show this step in 3D
        </button>
      ) : model === null ? (
        "No 3D model yet"
      ) : (
        "Loading the 3D view…"
      )}
    </div>
  );
}
