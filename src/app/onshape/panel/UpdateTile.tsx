"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { scopedTitle } from "@/lib/robotScope";
import { useBridge } from "./live/useBridge";
import { tileClass, TileBody } from "./tiles";
import { useBomUpdate } from "./useBomUpdate";
import { useModelUpdate } from "./useModelUpdate";

type Props = { systemId: string; robotId: string; robotLabel?: string | null; scope?: string | null };

// In the extension's window the changes are shown on Onshape's own model, on a page of their own (changes/); in
// Onshape's panel, and with an old copy of the extension, in the Commit window as before.
// One line to the extension per page: this tile has the panel home's.
export function UpdateTile(props: Props) {
  const { bridge } = useBridge();
  const goTo = useChangesPage(`systemId=${props.systemId}`);
  return <UpdateSystemTile {...props} goTo={bridge >= 2 ? goTo : undefined} />;
}
export function useChangesPage(owner: string) {
  const router = useRouter();
  const query = useSearchParams().toString();
  return (go: "bom" | "cad" | "basepart") => router.push(`/onshape/panel/changes?${query}&${owner}&go=${go}`);
}

// Update system in the Onshape panel (Harel, 2026-11-11): a window with two big buttons.
// Update BOM checks Onshape and opens the Commit window right there (the commit makes Onshape's
// "V<next> BOM release" version, and moves the 3D views too when ticked). Update CAD moves this
// system's 3D and the CAD version tree to the assembly as it is now, after its own Commit window
// (Harel, 2026-11-13): a new Onshape version when "Create version" is ticked, else a sub-version
// "V12 v1". Members don't browse the app from inside Onshape, so it never goes to the system
// page; the 3D rebuild runs from here. On Robot A / Robot B every button, window and note names
// the robot (`robotLabel` "Robot B", `scope` "Robot B · Intake"; Harel, 2026-12-16): they share
// the CAD as Onshape branches.
export function UpdateSystemTile({ systemId, robotId, robotLabel = null, scope = null, goTo }: Props & { goTo?: (go: "bom" | "cad") => void }) {
  const [choose, setChoose] = useState(false);
  const bom = useBomUpdate(systemId, robotId, scope);
  const cad = useModelUpdate("final", { systemId }, robotId, scope);
  const busy = bom.busy || cad.busy;
  const shownNote = cad.note ?? bom.note;
  const sub = cad.status ?? bom.status ?? (bom.waiting ? `${bom.waiting} ${bom.waiting === 1 ? "change" : "changes"} waiting: tap to commit` : (shownNote?.text ?? "Update the BOM or the CAD from Onshape"));
  return (
    <>
      <button
        type="button"
        disabled={busy}
        aria-busy={busy}
        onClick={() => (bom.reopen ? bom.reopen() : setChoose(true))}
        className={tileClass("accent")}
      >
        <TileBody icon={busy ? "" : "⟳"} title={busy ? "Loading…" : scopedTitle("Update system", robotLabel)} sub={sub} subClass={shownNote?.bad && !busy ? "!text-rose-200" : ""} />
        {busy && <span className="absolute top-1/2 left-9 h-8 w-8 -translate-y-1/2 animate-spin rounded-full border-4 border-white/30 border-t-white" aria-hidden />}
      </button>

      <Dialog open={choose} onClose={() => setChoose(false)} title={scopedTitle("Update system", scope)} width="w-[min(34rem,calc(100vw-2rem))]">
        <div className="grid gap-3 min-[420px]:grid-cols-2">
          <button
            type="button"
            className={tileClass("accent")}
            onClick={() => {
              setChoose(false);
              if (goTo) goTo("bom");
              else bom.check();
            }}
            {...costHint(CALL_COSTS.checkBom)}
          >
            <TileBody icon="☰" title={scopedTitle("Update BOM", robotLabel)} sub={scope ? `Check Onshape and commit ${scope}'s next BOM version` : "Check Onshape and commit the BOM's next version"} />
          </button>
          <button
            type="button"
            className={tileClass("violet")}
            {...costHint(CALL_COSTS.checkCad)}
            onClick={() => {
              setChoose(false);
              if (goTo) goTo("cad");
              else cad.check();
            }}
          >
            <TileBody icon="◈" title={scopedTitle("Update CAD", robotLabel)} sub={scope ? `See what changed, then move ${scope}'s 3D views and CAD version tree to now` : "See what changed, then move the 3D views and the CAD version tree to now"} />
          </button>
        </div>
      </Dialog>

      {cad.dialog}
      {bom.dialog}
    </>
  );
}
