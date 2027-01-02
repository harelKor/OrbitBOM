"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import { useActionState } from "react";
import { linkPrototypeStudio } from "./actions";
import { Choice } from "./Choice";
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
    <Choice title="A prototype" sub="Every solid part goes on its BOM, one of each" open>
    <form action={action} className="space-y-3">
      <SystemChoice robots={entries} systems={prototypes} idPrefix="prototype" words={{ robot: "Prototypes", system: "Prototype" }} />
      {!onshapeConnected && <p className="text-warn">Connect Onshape on your OrbitParts profile page to pull the parts.</p>}
      {state?.error && <p className="text-bad">{state.error}</p>}
      <button className="btn-primary min-h-10 w-full justify-center active:scale-[0.98]" disabled={pending} {...costHint(CALL_COSTS.linkAssembly)}>
        {pending ? "Linking and syncing…" : "Sync as prototype"}
      </button>
    </form>
    </Choice>
  );
}
