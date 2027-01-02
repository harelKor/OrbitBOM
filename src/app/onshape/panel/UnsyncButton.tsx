"use client";

import { useState, useTransition } from "react";
import { unsyncFromOnshape } from "./actions";

// Unsync (Harel, 2026-12-20): a small button at the bottom of the panel's home, asked once before
// it acts, since the next member to open the panel here would see the sync forms again.
export function UnsyncButton({ target, model, query, what, owner }: { target: { systemId: string } | { robotId: string }; model: "final" | "basepart"; query: string; what: string; owner: string }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const unsync = () =>
    start(async () => {
      const r = await unsyncFromOnshape(target, model, query);
      if (r?.error) setError(r.error);
    });
  if (!asking)
    return (
      <button type="button" className="block min-h-9 w-full text-center text-xs text-muted hover:text-fg hover:underline" onClick={() => setAsking(true)}>
        Unsync from {owner}
      </button>
    );
  return (
    <div className="mt-1 space-y-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4">
      <p>
        This Onshape tab stops being <strong>{owner}</strong>&apos;s {what}. {model === "final" ? "The BOM's parts, their history and versions stay in OrbitParts, and its 3D view is built again without it." : "Its 3D view is built again without it; its Geometry sketches are forgotten."} You can sync it again from this panel.
      </p>
      {error && <p className="text-bad">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn flex-1 active:scale-[0.98]" disabled={pending} onClick={() => setAsking(false)}>
          Cancel
        </button>
        <button type="button" className="btn-danger flex-1 active:scale-[0.98]" disabled={pending} onClick={unsync}>
          {pending ? "Unsyncing…" : "Unsync"}
        </button>
      </div>
    </div>
  );
}
