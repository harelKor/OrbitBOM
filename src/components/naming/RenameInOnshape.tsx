"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { renamePartsInOnshape } from "@/app/(app)/naming-actions";
import { costHint, renameCost } from "@/config/callCosts";
import { useCan } from "@/components/shell/ModeContext";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { safeAction } from "@/lib/safeAction";
import { renameInChunks, renameSummary } from "./renameInChunks";

type Named = { id: string; isManual: boolean; spareOf?: string | null; displayName: string | null; onshapeName: string | null; pushedName?: string | null };

// A part whose OrbitParts name hasn't reached Onshape yet (plan/part-naming.md). `pushedName` set
// to the name means it was written and waits for the next Update BOM to read it back.
export const waitsForOnshape = (p: Named) => !p.isManual && !p.spareOf && !!p.displayName?.trim() && p.displayName.trim() !== p.onshapeName && p.displayName.trim() !== p.pushedName;

// Rename in Onshape: never runs by itself. It lights up when a name changed and waits to be
// pressed (Harel, 2026-12-19). `label`: the Naming panel's wide button; without it, the part
// window's small icon beside the name.
export function RenameInOnshape({ parts, label, className = "" }: { parts: Named[]; label?: boolean; className?: string }) {
  const canName = useCan("draw");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  // Renamed so far in a run of more than one chunk.
  const [done, setDone] = useState<number | null>(null);
  const todo = parts.filter(waitsForOnshape);
  if (!canName || !todo.length) return null;
  const run = async () => {
    setBusy(true);
    const ids = todo.map((p) => p.id);
    const result = await renameInChunks(ids, (chunk) => safeAction(() => renamePartsInOnshape(chunk)), setDone);
    setBusy(false);
    setDone(null);
    const { text, bad } = renameSummary(result);
    toast(text, bad);
    router.refresh();
  };
  const n = todo.length;
  const progress = done !== null && done < n ? `Renamed ${done} of ${n}…` : null;
  const text = `Rename ${n === 1 ? "" : `${n} parts `}in Onshape`;
  return (
    <button
      type="button"
      onClick={run}
      disabled={busy}
      aria-label={text}
      title={label ? undefined : `${text}: the name here isn't in Onshape yet`}
      {...costHint(renameCost(n))}
      className={`${label ? "btn h-9 w-full justify-center gap-2 text-sm" : "btn h-8 shrink-0 gap-1.5 px-2 text-xs"} border-accent bg-accent/10 font-semibold text-accent ring-2 ring-accent/30 hover:bg-accent/20 active:scale-[0.98] disabled:opacity-60 pointer-coarse:h-9 ${className}`}
    >
      <Icon name={busy ? "clock" : "link"} className="h-3.5 w-3.5" />
      {label ? (busy ? (progress ?? "Renaming in Onshape…") : text) : busy ? (progress ? `${done}/${n}` : "…") : "To Onshape"}
    </button>
  );
}
