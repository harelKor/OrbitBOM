"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { downloadExport } from "@/components/bom/downloadExport";
import { useCan } from "@/components/shell/ModeContext";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import type { LayoutPlacement } from "@/db/schema";

// A Fab batch's Onshape layout (src/lib/fab/onshapeLayout.ts).
// In the Auto Layout window: "Create layout in Onshape" (then "Update layout in Onshape") puts the parts as
// arranged into a "Batch - <name>" assembly, flat with pockets up. No tab opens by itself (it stood
// blank while Onshape worked; Harel, 2026-12-24): once made, "Open Layout" (a plain link) and "Export
// STEP" are the bright buttons, here and on the open batch card. Update shows only when the layout is
// not the one in Onshape (`changed`).
export function OnshapeLayoutButton({
  groupId,
  placements,
  url: savedUrl = null,
  changed = false,
  old = false,
  where = "card",
  before,
  onBusy,
  onDone,
}: {
  groupId: string;
  placements?: LayoutPlacement[];
  url?: string | null;
  changed?: boolean;
  where?: "card" | "dialog";
  old?: boolean; // the batch card: the layout in Onshape isn't the batch's now
  before?: () => Promise<string | null>; // saves the layout first; why it couldn't, or null
  onBusy?: (busy: boolean) => void;
  onDone?: (url: string, sig: string) => void;
}) {
  const work = useCan("work");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const url = made ?? savedUrl;
  const [stepBusy, setStepBusy] = useState(false);

  const push = async () => {
    setBusy(true);
    setError(null);
    onBusy?.(true);
    let failed: string | null = (await before?.()) ?? null;
    if (failed) failed = `Not sent to Onshape: the layout isn't saved yet. ${failed}`;
    else try {
      const res = await fetch(`/api/groups/${groupId}/onshape-layout`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(placements ? { placements: placements.map(({ partId, copy, x, y, rotation }) => ({ partId, copy, x, y, rotation })) } : {}),
      });
      if (!res.ok) {
        const reason = res.headers.get("content-type")?.startsWith("text/plain") ? (await res.text()).trim() : "";
        failed = reason || `Couldn't create the layout in Onshape (${res.status}). Try again.`;
      } else {
        const out = (await res.json()) as { url: string; calls: number; copies: number; skipped: string[]; live: string[]; sig: string; fellBack?: boolean };
        if (!/^https:\/\/[a-z0-9-]+\.onshape\.com\/documents\/[0-9a-f]{24}\/w\/[0-9a-f]{24}\/e\/[0-9a-f]{24}$/i.test(out.url)) {
          failed = "Onshape didn't return a link to the new assembly. Try again.";
        } else {
          setMade(out.url);
          onDone?.(out.url, out.sig);
          const notes = [
            out.fellBack && "Onshape refused parts in the Batch Layouts document, so it's in the system's document",
            out.skipped.length > 0 && `left out (no 3D model or not in Onshape): ${out.skipped.join(", ")}`,
            out.live.length > 0 && `from the live Part Studio: ${out.live.join(", ")}`,
          ].filter(Boolean);
          toast(`${out.copies} part${out.copies === 1 ? "" : "s"} laid out in Onshape (${out.calls} Onshape call${out.calls === 1 ? "" : "s"})${notes.length ? `. ${notes.join("; ")}` : "."}`, notes.length > 0);
          router.refresh();
        }
      }
    } catch {
      failed = "Couldn't reach OrbitParts. Check your connection and try again.";
    }
    if (failed) {
      setError(failed);
      toast(failed, true);
    }
    setBusy(false);
    onBusy?.(false);
  };

  const step = async () => {
    setStepBusy(true);
    await downloadExport(`/api/groups/${groupId}/onshape-layout/step`, "POST");
    setStepBusy(false);
  };

  const btn =
    "press flex items-center gap-1 rounded-full border border-line-strong bg-surface px-2.5 py-1 text-xs font-bold text-fg-2 transition-colors duration-150 hover:border-sky-400/40 hover:text-sky-500 active:scale-[0.98] disabled:opacity-50";
  // Filled and bright once there's something to open; the glow is on what to press next.
  const bright = "press flex min-h-9 items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition duration-150 hover:brightness-110 active:scale-[0.98] disabled:opacity-50";
  const inDialog = where === "dialog";
  const canPush = inDialog && work && (!url || changed || busy);
  const next = inDialog && !busy;
  if (where === "card" && !url) return null;
  return (
    <span className="flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      {canPush && (
        <button
          // The window's main button: it confirms the layout, so it's filled and glows (Harel, 2026-12-24).
          className={`${bright} bg-accent text-white ${next ? "invite-glow" : ""}`}
          disabled={busy || (placements !== undefined && placements.length === 0)}
          onClick={() => void push()}
          {...costHint(CALL_COSTS.onshapeLayout)}
          title={url ? "Move the parts in the Onshape assembly to this layout" : "Make a Batch assembly in Onshape with every part flat, pockets up"}
        >
          <Icon name="cube" className="h-3.5 w-3.5" />
          {busy ? (url ? "Updating layout in Onshape…" : "Creating layout in Onshape…") : url ? "Update layout in Onshape" : "Create layout in Onshape"}
        </button>
      )}
      {url && (
        <>
          <a
            className={canPush ? btn : `${bright} bg-accent text-white ${next ? "invite-glow" : ""}`}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            title={changed ? "Open the batch's assembly in Onshape, as it was before your changes" : "Open the batch's assembly in Onshape"}
          >
            <Icon name="link" className="h-3.5 w-3.5" />
            Open Layout
          </a>
          <button className={canPush ? btn : `${bright} bg-amber-400 text-slate-900 ${next ? "invite-glow" : ""}`} style={{ "--invite": "251 191 36" } as React.CSSProperties} disabled={stepBusy || busy} onClick={() => void step()} {...costHint(CALL_COSTS.layoutStep)} title={changed ? "Download the batch's Onshape assembly as one STEP file, as it was before your changes" : "Download the batch's Onshape assembly as one STEP file"}>
            <Icon name="download" className="h-3.5 w-3.5" />
            {stepBusy ? "Preparing STEP…" : "Export STEP"}
          </button>
        </>
      )}
      {old && !made && (
        <span className="rounded-full bg-red-600 px-2.5 py-1 text-xs font-bold text-white" title="The batch or its parts changed since this layout was put in Onshape. Update it in Auto Layout.">
          Out of date
        </span>
      )}
      {error && where === "dialog" && (
        <span role="alert" className="basis-full text-xs font-medium text-rose-600 dark:text-rose-400">
          {error}
        </span>
      )}
    </span>
  );
}
