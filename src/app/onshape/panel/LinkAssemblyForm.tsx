"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import { useActionState } from "react";
import { linkAssembly, linkMainAssembly, setBatchLayoutsDocument } from "./actions";
import { Choice } from "./Choice";
import { SystemChoice, type ChoiceSystem } from "./SystemChoice";

// An unlinked assembly outside any Basepart document: a system's or the robot's Final, the
// assembly the BOM is read from (Harel, 2026-11-12), or the robot's Batch Layouts document.
export function LinkAssemblyForm({
  assemblyUrl,
  query,
  documentUrl,
  robots,
  systems,
  layoutsFor,
  onshapeConnected,
  isAdmin,
  first = true,
  otherBranch,
}: {
  assemblyUrl: string;
  query: string; // the panel's place, to come back to its home after linking
  documentUrl: string;
  robots: { id: string; name: string }[];
  systems: ChoiceSystem[]; // systems with no Final yet (started from their Basepart)
  layoutsFor: string[]; // robots whose Batch Layouts document this is
  onshapeConnected: boolean;
  isAdmin: boolean; // only admins can set the robot's Final
  first?: boolean; // the system's Final is open at first
  // The same tab is linked on another branch: "Robot B's Intake" (plan/onshape-branches.md).
  otherBranch?: { label: string; robotId: string | null; name: string | null };
}) {
  const [state, action, pending] = useActionState(linkAssembly.bind(null, assemblyUrl, query), undefined);
  const [mainState, mainAction, mainPending] = useActionState(linkMainAssembly.bind(null, assemblyUrl, query), undefined);
  const [layoutsState, layoutsAction, layoutsPending] = useActionState(setBatchLayoutsDocument.bind(null, documentUrl), undefined);

  if (!robots.length) return <p className="text-muted">Create a robot in OrbitParts first, then reopen this panel.</p>;
  return (
    <div className="space-y-2">
      {otherBranch && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-warn">
          This is <strong>{otherBranch.label}</strong>, on another branch. Sync this branch as its own system below.
        </p>
      )}
      {layoutsFor.length > 0 && (
        <p className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 font-semibold text-ok">
          ✓ Used as Batch Layouts document for {layoutsFor.join(", ")}
        </p>
      )}
      <Choice title="A system's Final" sub="The system's BOM is read from it" open={first}>
      <form action={action} className="space-y-3">
        <SystemChoice robots={robots} systems={systems} idPrefix="final" robotId={otherBranch?.robotId ?? undefined} name={otherBranch?.name ?? undefined} />
        {!onshapeConnected && <p className="text-warn">Connect Onshape on your OrbitParts profile page to pull the parts.</p>}
        {state?.error && <p className="text-bad">{state.error}</p>}
        <button className="btn-primary min-h-10 w-full justify-center active:scale-[0.98]" disabled={pending} {...costHint(CALL_COSTS.linkAssembly)}>
          {pending ? "Linking and syncing…" : "Sync as system Final"}
        </button>
      </form>
      </Choice>
      {isAdmin && (
        <Choice title="The whole robot's Final" sub="The assembly with every system's Final in it">
        <form action={mainAction} className="space-y-3">
          <select name="robotId" aria-label="Robot" className="input" required>
            {robots.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          {mainState?.error && <p className="text-bad">{mainState.error}</p>}
          <button className="btn min-h-10 w-full justify-center active:scale-[0.98]" disabled={mainPending}>
            {mainPending ? "Linking…" : "Sync as robot Final"}
          </button>
        </form>
        </Choice>
      )}
      <Choice title="Batch Layouts" sub="Shop Fab puts each batch's layout in this document">
      <form action={layoutsAction} className="space-y-3">
        {robots.length > 1 && (
          <select name="robotId" aria-label="Robot" className="input" required>
            {robots.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
        {robots.length === 1 && <input type="hidden" name="robotId" value={robots[0].id} />}
        {layoutsState?.error && <p className="text-bad">{layoutsState.error}</p>}
        {layoutsState?.saved && !layoutsPending && <p className="text-ok">Saved.</p>}
        <button className="btn min-h-10 w-full justify-center active:scale-[0.98]" disabled={layoutsPending}>
          {layoutsPending ? "Saving…" : robots.length === 1 ? `Use this document for ${robots[0].name}'s Batch Layouts` : "Use this document for the robot's Batch Layouts"}
        </button>
      </form>
      </Choice>
    </div>
  );
}
