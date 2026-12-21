"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { renamePartsInOnshape } from "@/app/(app)/naming-actions";
import { Dialog } from "@/components/Dialog";
import { useCan } from "@/components/shell/ModeContext";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { costHint, renameCost } from "@/config/callCosts";
import { safeAction } from "@/lib/safeAction";
import { renameInChunks, renameSummary } from "./renameInChunks";

// Once a part is renamed in OrbitParts, a window in the middle offers to rename it in Onshape too,
// each part's old and new names listed (Harel, 2026-12-19). Nothing reaches Onshape until it's
// pressed; "Not now" leaves the part window's highlighted To Onshape button for later.

export type Renamed = { id: string; from: string | null; to: string };
const RENAMED_EVENT = "orbit:renamed";

type Named = { id: string; isManual: boolean; spareOf?: string | null; onshapeName: string | null; pushedName?: string | null };

// Called after a rename is saved. Parts with nothing in Onshape to rename (manual parts, spare
// copies, a name equal to Onshape's) are left out.
export function announceRenames(list: { part: Named; to: string | null }[]) {
  const renamed: Renamed[] = list.flatMap(({ part, to }) => {
    const inOnshape = part.pushedName ?? part.onshapeName;
    const name = to?.trim();
    return !part.isManual && !part.spareOf && name && name !== inOnshape ? [{ id: part.id, from: inOnshape, to: name }] : [];
  });
  if (renamed.length) window.dispatchEvent(new CustomEvent<Renamed[]>(RENAMED_EVENT, { detail: renamed }));
}

// Mounted once in the shell, so a rename anywhere (the Naming panel, a card's name, the part window)
// opens it.
export function RenameWindowHost() {
  const canName = useCan("draw");
  const router = useRouter();
  const [list, setList] = useState<Renamed[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const more = (e as CustomEvent<Renamed[]>).detail;
      // A second rename while it's open joins the list (the newest name wins).
      setList((now) => [...now.filter((r) => !more.some((m) => m.id === r.id)), ...more]);
    };
    window.addEventListener(RENAMED_EVENT, on);
    return () => window.removeEventListener(RENAMED_EVENT, on);
  }, []);
  if (!canName) return null;
  const n = list.length;
  const run = async () => {
    setBusy(true);
    const result = await renameInChunks(list.map((p) => p.id), (chunk) => safeAction(() => renamePartsInOnshape(chunk)), setDone);
    setBusy(false);
    setDone(null);
    const { text, bad } = renameSummary(result);
    toast(text, bad);
    if (result.renamed) router.refresh();
    // Stopped before anything was renamed (offline, out of calls): the list stays to try again.
    if (!result.stopped || result.renamed) setList([]);
  };
  return (
    <Dialog open={n > 0} onClose={() => !busy && setList([])} title={`Rename ${n === 1 ? "it" : `${n} parts`} in Onshape too?`} compact>
      <ul className="-mx-1 max-h-[50vh] space-y-1 overflow-y-auto px-1">
        {list.map((r) => (
          <li key={r.id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md bg-raised/60 px-2 py-1.5 text-sm">
            <span dir="auto" className="min-w-0 truncate text-muted line-through decoration-rose-500/70" title={r.from ?? ""}>
              {r.from || "(no name)"}
            </span>
            <span className="text-xs text-subtle">→</span>
            <span dir="auto" className="min-w-0 truncate rounded bg-accent/10 px-1.5 font-mono font-semibold text-accent ring-1 ring-accent/40" title={r.to}>
              {r.to}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-subtle">Onshape gets the new names in each part&apos;s workspace. The BOM shows them as renamed, not as new parts, at the next Update BOM.</p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn h-9 px-4" onClick={() => setList([])} disabled={busy}>
          Not now
        </button>
        <button type="button" className="btn-primary h-9 gap-2 px-4" onClick={run} disabled={busy} {...costHint(renameCost(n))}>
          <Icon name={busy ? "clock" : "link"} className="h-4 w-4" />
          {busy ? (done !== null && done < n ? `Renamed ${done} of ${n}…` : "Renaming…") : `Rename ${n === 1 ? "" : `${n} `}in Onshape`}
        </button>
      </div>
    </Dialog>
  );
}
