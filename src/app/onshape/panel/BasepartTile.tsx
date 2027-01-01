"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import { scopedTitle } from "@/lib/robotScope";
import { useBridge } from "./live/useBridge";
import { tileClass, TileBody } from "./tiles";
import { useChangesPage } from "./UpdateTile";
import { useModelUpdate } from "./useModelUpdate";

// Update on a Basepart (Harel, 2026-11-12, 2026-11-13): the Basepart has no BOM, so its update is
// the Basepart 3D model (its Part Studio or assembly, and its Geometry sketches). Like Update CAD:
// Loading… while Onshape is checked, the Commit window with the parts that changed, Create version
// or a sub-version, then the Basepart 3D rebuilds from here. A system's Basepart, or the robot's
// own when `systemId` is null. On Robot A / Robot B the button and its window name the robot
// (`robotLabel` "Robot B", `scope` "Robot B · Intake"; Harel, 2026-12-16).
type Props = { robotId: string; systemId: string | null; robotLabel?: string | null; scope?: string | null };
export function BasepartTile(props: Props) {
  const { bridge } = useBridge();
  const goTo = useChangesPage(`${props.systemId ? `systemId=${props.systemId}` : `robotId=${props.robotId}`}&model=basepart`);
  return <UpdateBasepartTile {...props} goTo={bridge >= 2 ? goTo : undefined} />; // as UpdateTile
}
export function UpdateBasepartTile({ robotId, systemId, robotLabel = null, scope = null, goTo }: Props & { goTo?: (go: "basepart") => void }) {
  const u = useModelUpdate("basepart", systemId ? { systemId } : { robotId }, robotId, scope);
  return (
    <>
      <button type="button" onClick={() => (u.reopen ? u.reopen() : goTo ? goTo("basepart") : u.check())} disabled={u.busy} aria-busy={u.busy} className={tileClass("accent")} {...(u.reopen ? {} : costHint(CALL_COSTS.checkCad))}>
        <TileBody icon={u.busy ? "" : "⟳"} title={u.busy ? "Loading…" : scopedTitle("Update Basepart", robotLabel)} sub={u.status ?? u.note?.text ?? "See what changed, then update the Basepart's 3D and version tree"} subClass={u.note?.bad && !u.busy ? "!text-rose-100" : ""} />
        {u.busy && <span className="absolute top-1/2 left-9 h-8 w-8 -translate-y-1/2 animate-spin rounded-full border-4 border-white/30 border-t-white" aria-hidden />}
      </button>
      {u.dialog}
    </>
  );
}
