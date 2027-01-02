"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { CALL_COSTS } from "@/config/callCosts";
import { useBridge } from "./live/useBridge";
import { UpdateButton } from "./UpdateButton";
import { useBomUpdate } from "./useBomUpdate";
import { useModelUpdate } from "./useModelUpdate";

// The words of the three updates, one place for all.
export const BOM = { icon: "list", title: "Update BOM", sub: "Parts and amounts, as the BOM's next version", cost: CALL_COSTS.checkBom } as const;
export const CAD = { icon: "cube", title: "Update CAD", sub: "The 3D views and the CAD version tree", cost: CALL_COSTS.checkCad } as const;
export const BASE = { icon: "cube", title: "Update Basepart", sub: "The Basepart's 3D and version tree", cost: CALL_COSTS.checkCad } as const;

// In the extension's window the changes are shown on Onshape's own model, on a page of their own (changes/); in
// Onshape's panel, and with an old copy of the extension, in the Commit window as before.
function useChangesPage(owner: string) {
  const router = useRouter();
  const query = useSearchParams().toString();
  return (go: "bom" | "cad" | "basepart") => router.push(`/onshape/panel/changes?${query}&${owner}&go=${go}`);
}

// Update BOM checks Onshape and opens the Commit window right there (the commit makes Onshape's "V<next> BOM release"
// version, and moves the 3D views too when ticked). Update CAD moves this system's 3D and the CAD version tree to the
// assembly as it is now, after its own Commit window (Harel, 2026-11-13): a new Onshape version when "Create version" is
// ticked, else a sub-version "V12 v1". Members don't browse the app from inside Onshape, so neither goes to the system
// page; the 3D rebuild runs from here. On Robot A / Robot B every window and note names the robot (`scope` "Robot B ·
// Intake"; Harel, 2026-12-16): they share the CAD as Onshape branches. Two buttons at once, no window to choose in
// between (Harel, 2027-01-02).
export function UpdateSystem({ systemId, robotId, scope = null, onModel = true }: { systemId: string; robotId: string; scope?: string | null; onModel?: boolean }) {
  const { bridge } = useBridge();
  const goTo = useChangesPage(`systemId=${systemId}`);
  const bom = useBomUpdate(systemId, robotId, scope);
  const cad = useModelUpdate("final", { systemId }, robotId, scope);
  const busy = bom.busy || cad.busy;
  const go = onModel && bridge >= 2;
  return (
    <div className="space-y-2">
      <UpdateButton {...BOM} u={bom} disabled={busy} main waiting={bom.waiting} onPress={go ? () => goTo("bom") : undefined} />
      <UpdateButton {...CAD} u={cad} disabled={busy} waiting={cad.window?.changes.length} onPress={go ? () => goTo("cad") : undefined} />
      {cad.dialog}
      {bom.dialog}
    </div>
  );
}

// A Basepart (Harel, 2026-11-12, 2026-11-13) has no BOM, so its update is its 3D model (its Part Studio or assembly, and
// its Geometry sketches), like Update CAD. A system's Basepart, or the robot's own when `systemId` is null.
export function UpdateBasepart({ robotId, systemId, scope = null, onModel = true }: { robotId: string; systemId: string | null; scope?: string | null; onModel?: boolean }) {
  const { bridge } = useBridge();
  const goTo = useChangesPage(`${systemId ? `systemId=${systemId}` : `robotId=${robotId}`}&model=basepart`);
  const u = useModelUpdate("basepart", systemId ? { systemId } : { robotId }, robotId, scope);
  return (
    <>
      <UpdateButton {...BASE} u={u} disabled={u.busy} main waiting={u.window?.changes.length} onPress={onModel && bridge >= 2 ? () => goTo("basepart") : undefined} />
      {u.dialog}
    </>
  );
}
