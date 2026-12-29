"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import { useActionState } from "react";
import { linkPrototypeStudio } from "./actions";
import { SystemChoice, type ChoiceRobot, type ChoiceSystem } from "./SystemChoice";

// The panel in an unlinked Part Studio, when there is a Prototypes entry (Harel, 2026-12-20): sync
// it as a prototype, BOM and 3D, with no assembly. Above the Basepart forms.
export function PrototypeStudioForm({
  studioUrl,
  query,
  entries,
  prototypes,
  onshapeConnected,
}: {
  studioUrl: string;
  query: string;
  entries: ChoiceRobot[]; // Prototypes entries
  prototypes: ChoiceSystem[]; // their prototypes with no Onshape link yet
  onshapeConnected: boolean;
}) {
  const [state, action, pending] = useActionState(linkPrototypeStudio.bind(null, studioUrl, query), undefined);
  return (
    <form action={action} className="space-y-3 border-b border-line pb-5">
      <h1 className="text-base font-semibold">Sync as prototype</h1>
      <p className="text-muted">Every solid part in this Part Studio goes on the prototype&apos;s BOM, one of each, and it shows in 3D as it is here.</p>
      <SystemChoice robots={entries} systems={prototypes} idPrefix="prototype" words={{ robot: "Prototypes", system: "Prototype" }} />
      {!onshapeConnected && <p className="text-amber-700">Connect Onshape on your OrbitParts profile page to pull the parts.</p>}
      {state?.error && <p className="text-rose-700 dark:text-rose-300">{state.error}</p>}
      <button className="btn-primary w-full active:scale-[0.98]" disabled={pending} {...costHint(CALL_COSTS.linkAssembly)}>
        {pending ? "Linking and syncing…" : "Sync as prototype"}
      </button>
    </form>
  );
}
