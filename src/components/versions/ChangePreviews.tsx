"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SceneTools, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { useMeasurePicks } from "@/components/dashboard/useMeasurePicks";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { modalOpened } from "@/components/ui/TopLayer";
import { MeasureBox } from "@/components/viewer/MeasureBox";

const ModelCanvas = dynamic(() => import("@/components/dashboard/ModelCanvas").then((m) => m.ModelCanvas), { ssr: false });
const NO_COLORS = new Map<string, string>();
const noop = () => {};

// Where one side's 3D comes from: a GET, or a POST when it has a body.
export type PreviewSource = { url: string; body?: string };
type Loaded = { model: ViewerModel | null; error: string | null };
type Side = "before" | "after";

function usePreview(source: PreviewSource | null): Loaded {
  const [loaded, setLoaded] = useState<Loaded>({ model: null, error: null });
  const url = source?.url;
  const body = source?.body;
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body } : undefined)
      .then(async (res) => {
        const r = (await res.json().catch(() => ({}))) as { model?: ViewerModel; error?: string };
        if (cancelled) return;
        setLoaded(r.model ? { model: r.model, error: null } : { model: null, error: r.error ?? `The 3D preview failed (${res.status}).` });
      })
      .catch(() => !cancelled && setLoaded({ model: null, error: "The 3D preview couldn't load." }));
    return () => {
      cancelled = true;
    };
  }, [url, body]);
  return loaded;
}

// A change's 3D in the Commit windows: Before → After for a changed shape, one view for the rest
// (its `label`). A tap on a view opens it full screen with the usual 3D tools (Harel, 2026-12-22);
// a mouse drag still turns the small one.
export function ChangePreviews({ name, before, after, label }: { name: string; before: PreviewSource | null; after: PreviewSource | null; label: string }) {
  const b = usePreview(before);
  const a = usePreview(after);
  const [stage, setStage] = useState<Side | null>(null);
  return (
    <>
      {before && after ? (
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
          <Preview {...b} label="Before" onOpen={() => setStage("before")} />
          <Icon name="arrow" className="h-5 w-5 text-accent" />
          <Preview {...a} label="After" onOpen={() => setStage("after")} />
        </div>
      ) : (
        <div className="grid grid-cols-1">
          {before && <Preview {...b} label={label} onOpen={() => setStage("before")} />}
          {after && <Preview {...a} label={label} onOpen={() => setStage("after")} />}
        </div>
      )}
      {stage && <PreviewStage name={name} sides={before && after ? { before: b, after: a } : null} only={before ? b : a} side={stage} onSide={setStage} onClose={() => setStage(null)} />}
    </>
  );
}

function Preview({ model, error, label, onOpen }: Loaded & { label: string; onOpen: () => void }) {
  const press = useRef<{ x: number; y: number; id: number } | null>(null);
  return (
    <div
      className={`relative h-44 overflow-hidden stage-frame ${model ? "cursor-zoom-in hover:border-accent/60" : ""}`}
      onPointerDownCapture={(e) => {
        press.current = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
      }}
      onPointerUpCapture={(e) => {
        const p = press.current;
        press.current = null;
        if (!p || p.id !== e.pointerId || !model || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) return;
        if ((e.target as HTMLElement).closest("button")) return;
        onOpen();
      }}
    >
      <span className="pointer-events-none absolute top-2 left-2 z-10 rounded-full bg-surface/90 px-2 py-0.5 text-[0.6875rem] font-semibold text-muted">{label}</span>
      {model && (
        // Touch: a finger here scrolls the window and a tap opens it big, where it turns (phone
        // audit G8, Harel 2026-11-19: two live views caught every scroll).
        <div className="absolute inset-0 pointer-coarse:pointer-events-none">
          <ModelCanvas model={model} colors={NO_COLORS} mode="cad" locateKey={null} onLocated={noop} cube={false} />
        </div>
      )}
      {model && (
        <button
          type="button"
          onClick={onOpen}
          aria-label="Open full screen"
          title="Open full screen"
          className="press absolute top-1.5 right-1.5 z-10 flex size-7 items-center justify-center rounded-md bg-surface/90 text-muted shadow-sm hover:text-fg active:scale-[0.98] pointer-coarse:size-9"
        >
          <Icon name="expand" className="h-3.5 w-3.5" />
        </button>
      )}
      {!model && <div className="absolute inset-0 flex items-center justify-center p-3 text-center text-xs text-muted">{error ?? "Loading…"}</div>}
    </div>
  );
}

type Pose = Parameters<SceneTools["setPose"]>[0];

// One side over the whole screen: the view cube and its menu (views, section, exploded view), the
// right-click menu and measuring, as in every 3D view. Before | After switches sides from the same
// camera, so what changed stands out.
function PreviewStage({ name, sides, only, side, onSide, onClose }: { name: string; sides: Record<Side, Loaded> | null; only: Loaded; side: Side; onSide: (s: Side) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { model, error } = sides ? sides[side] : only;
  const { tools, setTools, measured, setMeasured, clear, picked } = useMeasurePicks();
  const pose = useRef<Pose | null>(null);
  const names = useMemo(() => new Map((model?.placements ?? []).map((p) => [p.k, name])), [model, name]);

  useEffect(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    d.showModal();
    modalOpened(d);
  }, []);
  useEffect(() => {
    const keep = pose.current;
    if (!tools || !keep) return;
    let gone = false;
    void tools.whenLoaded().then(() => {
      if (gone) return;
      // A part drawn somewhere else in its Part Studio would be off the screen: then only the angle
      // is kept, framed on the part as it loaded.
      const own = tools.pose();
      const away = Math.hypot(...own.target.map((v, i) => v - keep.target[i]));
      tools.setPose(away < Math.max(keep.half, own.half) ? keep : { ...own, dir: keep.dir, projection: keep.projection }, false);
    });
    return () => {
      gone = true;
    };
  }, [tools]);
  // Esc drops the picks before it closes the window (capture: ahead of the window's own Esc).
  useEffect(() => {
    if (!picked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      clear();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [picked, clear]);

  return (
    <dialog
      ref={dialog}
      aria-label={name}
      onClose={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-0 modal h-dvh max-h-none w-screen max-w-none overflow-hidden rounded-none p-0"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-3 border-b border-line px-4 py-2">
          <h2 translate="no" dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold">
            {name}
          </h2>
          {sides && (
            <Segmented
              label="Before or after"
              value={side}
              onChange={(s) => {
                pose.current = tools?.pose() ?? null;
                onSide(s);
              }}
              options={[
                { value: "before", label: "Before" },
                { value: "after", label: "After" },
              ]}
            />
          )}
          <button type="button" onClick={() => dialog.current?.close()} className="press flex size-9 shrink-0 items-center justify-center rounded text-muted hover:text-fg" aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="relative min-h-0 flex-1">
          {model ? (
            <ModelCanvas key={side} model={model} colors={NO_COLORS} mode="cad" locateKey={null} onLocated={noop} names={names} onTools={setTools} onMeasure={setMeasured} cube />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted">{error ?? "Loading…"}</div>
          )}
          <MeasureBox measured={measured} onClear={clear} />
        </div>
      </div>
    </dialog>
  );
}
