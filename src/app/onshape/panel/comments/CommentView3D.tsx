"use client";

import { useEffect, useMemo, useState } from "react";
import { ModelCanvas, type MeasureInfo, type SceneTools, type ViewerModel } from "@/components/dashboard/ModelCanvas";
import { Dialog } from "@/components/Dialog";
import { MeasureBox } from "@/components/viewer/MeasureBox";
import type { ReviewComment } from "@/lib/data/cadReview";
import { anchorKindName } from "@/lib/reviews/anchor";

const NO_COLORS = new Map<string, string>();
const noop = () => {};

// A comment's part tag in the Onshape panel (Harel, 2026-12-24): the app can't pick anything in
// Onshape itself, so the tag opens the comment's system in 3D here, close up on the edge, face or
// corner it's linked to, highlighted (the whole part on a comment without one).
export function CommentView3D({ c, robotId, onClose }: { c: ReviewComment; robotId: string; onClose: () => void }) {
  const [model, setModel] = useState<ViewerModel | null | "failed" | undefined>(undefined);
  const [tools, setTools] = useState<SceneTools | null>(null);
  const [measured, setMeasured] = useState<MeasureInfo>({ picks: [], rows: [], parts: [] }); // what's selected, with its size
  const names = useMemo(() => new Map(c.partKey && c.partName ? [[c.partKey, c.partName]] : []), [c.partKey, c.partName]);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let live = true;
    const load = async (system: string | null) => {
      const q = new URLSearchParams({ ...(system && { system }), ...(c.model === "basepart" && { model: "basepart" }) });
      const r = await fetch(`/api/robots/${robotId}/model?${q}`);
      if (!r.ok) throw new Error(String(r.status));
      return ((await r.json()) as { model: ViewerModel | null }).model;
    };
    (async () => {
      // A part another system draws (an older comment, or one moved since): the whole robot has it.
      const own = await load(c.systemId);
      const has = !c.systemId || own?.placements.some((p) => p.k === c.partKey);
      return has ? own : ((await load(null)) ?? own);
    })()
      .then((m) => live && setModel(m))
      .catch(() => live && setModel("failed"));
    return () => {
      live = false;
    };
  }, [c.model, c.partKey, c.systemId, robotId]);

  useEffect(() => {
    if (!tools) return;
    let live = true;
    tools.setQuality(1, false); // not High: the panel is narrow, and Onshape draws beside it
    tools.setInset({ top: 0, right: 0, bottom: 110, left: 0 }); // the box with the edge's size
    // Once every file is in: the part's own may come last.
    void tools.whenLoaded().then(() => {
      if (!live) return;
      const shown = (!!c.anchors?.length && tools.showAnchors(c.anchors)) || (!!c.anchor && tools.showAnchor(c.anchor)) || (!!c.partKey && tools.showPartAt(c.partKey, c.pin));
      setMissing(!shown);
    });
    return () => {
      live = false;
    };
  }, [tools, c]);

  return (
    <Dialog
      open
      onClose={onClose}
      width="w-[calc(100vw-1rem)]"
      compact
      title={
        <span className="block min-w-0">
          <span translate={c.partName ? "no" : undefined} className="block truncate">{c.partName ?? "A part"}</span>
          <span className="flex gap-1.5 text-xs font-normal text-muted">
            <span>{c.anchor ? anchorKindName(c.anchor) : "The whole part"}</span>
            {c.systemName && <span translate="no" dir="auto" className="truncate">· {c.systemName}</span>}
          </span>
        </span>
      }
    >
      <div className="relative h-[calc(100dvh-7rem)] min-h-64 overflow-hidden">
        {model && model !== "failed" ? (
          <ModelCanvas model={model} colors={NO_COLORS} mode="cad" locateKey={null} onLocated={noop} onTools={setTools} onMeasure={setMeasured} names={names} />
        ) : (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted">
            {model === undefined ? "Loading the 3D model…" : model === null ? "No 3D model yet. Open the CAD page to build it." : "The 3D model couldn't load."}
          </p>
        )}
        <MeasureBox measured={measured} />
        {missing && <p className="absolute inset-x-3 bottom-3 rounded-md border border-line bg-surface/95 px-3 py-2 text-center text-xs text-fg-2" role="status">{"That part isn't in this 3D model."}</p>}
      </div>
    </Dialog>
  );
}
