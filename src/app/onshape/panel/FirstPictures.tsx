"use client";

import { useEffect, useState } from "react";

// Right after a first sync (linkAssembly adds &pictures=<when> to the panel's address), the server
// builds the system's 3D model in the background. This panel, a CAD member's browser already open,
// waits for that model and draws the parts' pictures from it, so the BOM shows them within a minute
// or two instead of whenever a CAD member next opens a 3D view (Harel, 2026-12-21).
const POLL_MS = 5000;
const GIVE_UP_MS = 15 * 60_000;

type State = { kind: "waiting" } | { kind: "drawing"; done: number; total: number } | { kind: "ready"; stored: number } | null;

export function FirstPictures({ robotId, systemId }: { robotId: string; systemId: string }) {
  const [state, setState] = useState<State>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const after = Number(url.searchParams.get("pictures"));
    if (!(after > 0)) return;
    // A reload shouldn't start it again.
    url.searchParams.delete("pictures");
    window.history.replaceState(window.history.state, "", url);
    let stopped = false;
    const timer = setTimeout(async () => {
      setState({ kind: "waiting" });
      // three.js only loads here, once there's something to draw.
      const { drawPictures } = await import("@/components/viewer/pictures");
      while (!stopped && Date.now() - after < GIVE_UP_MS) {
        const stored = await drawPictures(robotId, systemId, (done, total) => !stopped && setState({ kind: "drawing", done, total }), { after });
        if (stopped) return;
        if (stored !== null) return setState(stored ? { kind: "ready", stored } : null);
        await new Promise((r) => setTimeout(r, POLL_MS));
      }
      if (!stopped) setState(null);
    }, 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [robotId, systemId]);

  if (!state) return null;
  return (
    <p role="status" className="mb-3 rounded-md border bg-surface px-3 py-2 text-xs text-muted tabular-nums">
      {state.kind === "waiting"
        ? "Part pictures: waiting for the 3D model…"
        : state.kind === "drawing"
          ? `Drawing part pictures ${state.done}/${state.total}…`
          : `Part pictures ready (${state.stored}).`}
    </p>
  );
}
