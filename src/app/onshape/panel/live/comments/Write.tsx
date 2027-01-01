"use client";

import { useEffect, useRef, useState } from "react";
import type { Picked } from "@/lib/panel/bridge";
import { rowsFor, viewAt, type Live } from "@/lib/panel/live";
import type { PanelVersion } from "@/lib/reviews/panelVersion";
import { commentHere } from "../actions";
import { Close } from "../Close";
import type { StripProps } from "../strip";

// The comment goes on the part and the point picked when "Comment here" was pressed, on the Onshape version the
// panel's own comment page would use.
export function Write({ b, live, reload, picked, onClose }: StripProps & { live: Live; picked: Picked | null; onClose: () => void }) {
  const place = b.place!;
  const row = picked?.key ? rowsFor(live, picked.key, picked.name)[0] : undefined;
  const systemId = live.link ? live.link.systemId : (row?.systemId ?? null);
  const partName = row?.name ?? picked?.name ?? null;
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const version = useRef<Promise<PanelVersion["version"]>>(Promise.resolve(null));
  useEffect(() => {
    if (!systemId) return;
    const q = new URLSearchParams({ systemId, did: place.did, wv: place.wvm === "v" ? "v" : "w", wvId: place.wvmid });
    version.current = fetch(`/api/panel/version?${q}`)
      .then((r) => (r.ok ? (r.json() as Promise<PanelVersion>) : null))
      .then((v) => v?.version ?? null)
      .catch(() => null);
  }, [systemId, place.did, place.wvm, place.wvmid]);

  async function save() {
    if (busy || !body.trim()) return;
    setBusy(true);
    setError(null);
    const final = live.link; // its tab's points are the 3D view's own
    const r = await version.current
      .then((v) =>
        commentHere({
          robotId: live.robot!.id,
          systemId,
          model: live.link?.model ?? "final",
          body,
          part: picked?.key ? { key: picked.key, name: partName } : null,
          version: v,
          world: final && place.kind === "assembly" ? (picked?.world ?? null) : null,
          local: picked?.local ?? null,
          view: final && place.kind === "assembly" && picked?.world ? viewAt(picked.view, picked.world) : null,
        }),
      )
      .catch(() => ({ error: "Couldn't save it. Check the connection and try again." }));
    setBusy(false);
    if (r.error) return setError(r.error);
    reload();
    onClose();
  }

  return (
    <div className="space-y-2 border-b border-line p-3">
      <div className="flex items-center gap-2 text-xs text-muted">
        <span className="min-w-0 truncate">
          On{" "}
          <b translate="no" className="text-fg-2">
            {partName ?? "the model"}
          </b>
        </span>
        <Close onClose={onClose} />
      </div>
      <textarea
        autoFocus
        dir="auto"
        rows={3}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void save();
          }
        }}
        placeholder="What should change here?"
        className="input w-full resize-none"
      />
      {error && <p className="text-xs text-bad">{error}</p>}
      <button onClick={save} disabled={busy || !body.trim()} className="btn-primary h-9 w-full text-sm active:scale-[0.98] disabled:opacity-60">
        {busy ? "Saving…" : "Comment"}
      </button>
    </div>
  );
}
