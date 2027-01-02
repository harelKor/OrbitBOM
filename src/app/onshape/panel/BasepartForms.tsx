"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import { useActionState } from "react";
import { replaceBasepart, saveGeometry, syncBasepart } from "./actions";
import { Choice } from "./Choice";
import { GeometryPicker } from "./GeometryPicker";
import { SystemChoice, type ChoiceRobot, type ChoiceSystem } from "./SystemChoice";
import type { GeometrySketch } from "@/db/schema";

// The panel in an unlinked Part Studio (Harel, 2026-11-12): only "Sync as system Basepart", and
// for admins "Sync as robot Basepart". A Basepart is 3D and comments only, no BOM; its Geometry
// sketches are chosen here.
export function SyncBasepartForm({
  studioUrl,
  query,
  robots,
  systems,
  isAdmin,
  onshapeConnected,
  first = true,
}: {
  first?: boolean; // open at first
  studioUrl: string;
  query: string;
  robots: ChoiceRobot[];
  systems: ChoiceSystem[]; // systems with no Basepart yet (started from their Final)
  isAdmin: boolean;
  onshapeConnected: boolean;
}) {
  const [state, action, pending] = useActionState(syncBasepart.bind(null, studioUrl, query, "system"), undefined);
  const [robotState, robotAction, robotPending] = useActionState(syncBasepart.bind(null, studioUrl, query, "robot"), undefined);
  if (!robots.length) return <p className="text-muted">Create a robot in OrbitParts first, then reopen this panel.</p>;
  return (
    <div className="space-y-2">
      {!onshapeConnected && <p className="text-warn">Connect Onshape on your OrbitParts profile page to show it in 3D.</p>}
      <Choice title="A system's Basepart" sub="3D and comments. The BOM comes later, from its Final" open={first}>
      <form action={action} className="space-y-3">
        <SystemChoice robots={robots} systems={systems} idPrefix="basepart" />
        <GeometryPicker studioUrl={studioUrl} />
        {state?.error && <p className="text-bad">{state.error}</p>}
        <button className="btn-primary min-h-10 w-full justify-center active:scale-[0.98]" disabled={pending} {...costHint(CALL_COSTS.basepart)}>
          {pending ? "Syncing…" : "Sync as system Basepart"}
        </button>
      </form>
      </Choice>
      {isAdmin && (
        <Choice title="The whole robot's Basepart" sub="What every system starts from">
        <form action={robotAction} className="space-y-3">
          <select name="robotId" aria-label="Robot" className="input" required>
            {robots.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <GeometryPicker studioUrl={studioUrl} />
          {robotState?.error && <p className="text-bad">{robotState.error}</p>}
          <button className="btn min-h-10 w-full justify-center active:scale-[0.98]" disabled={robotPending} {...costHint(CALL_COSTS.basepart)}>
            {robotPending ? "Syncing…" : "Sync as robot Basepart"}
          </button>
        </form>
        </Choice>
      )}
    </div>
  );
}

// The panel in an unlinked assembly in the same document as a Basepart Part Studio: "Replace as
// system Basepart", and for admins "Replace as robot Basepart" in the robot's document.
export function ReplaceBasepartForm({
  assemblyUrl,
  query,
  systems,
  robots,
}: {
  assemblyUrl: string;
  query: string;
  systems: { id: string; name: string; robotName: string }[];
  robots: ChoiceRobot[]; // admins only
}) {
  const [state, action, pending] = useActionState(replaceBasepart.bind(null, assemblyUrl, query, "system"), undefined);
  const [robotState, robotAction, robotPending] = useActionState(replaceBasepart.bind(null, assemblyUrl, query, "robot"), undefined);
  return (
    <div className="space-y-2">
      {systems.length > 0 && (
        <Choice title="The system's Basepart" sub="Takes its Part Studio's place. The Geometry sketches stay" open>
        <form action={action} className="space-y-3">
          {systems.length > 1 ? (
            <select name="id" aria-label="System" className="input" required>
              {systems.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.robotName} · {s.name}
                </option>
              ))}
            </select>
          ) : (
            <>
              <input type="hidden" name="id" value={systems[0].id} />
              <p className="font-semibold">
                {systems[0].robotName} · {systems[0].name}
              </p>
            </>
          )}
          {state?.error && <p className="text-bad">{state.error}</p>}
          <button className="btn-primary min-h-10 w-full justify-center active:scale-[0.98]" disabled={pending} {...costHint(CALL_COSTS.basepart)}>
            {pending ? "Replacing…" : "Replace as system Basepart"}
          </button>
        </form>
        </Choice>
      )}
      {robots.length > 0 && (
        <Choice title="The whole robot's Basepart" sub="Takes its Part Studio's place" open={!systems.length}>
        <form action={robotAction} className="space-y-3">
          {robots.length > 1 ? (
            <select name="id" aria-label="Robot" className="input" required>
              {robots.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          ) : (
            <input type="hidden" name="id" value={robots[0].id} />
          )}
          {robotState?.error && <p className="text-bad">{robotState.error}</p>}
          <button className="btn min-h-10 w-full justify-center active:scale-[0.98]" disabled={robotPending} {...costHint(CALL_COSTS.basepart)}>
            {robotPending ? "Replacing…" : robots.length === 1 ? `Replace as ${robots[0].name}'s Basepart` : "Replace as robot Basepart"}
          </button>
        </form>
        </Choice>
      )}
    </div>
  );
}

// The panel's Geometry page: the Basepart's sketches chosen again.
export function GeometryForm({ target, id, query, studioUrl, initial }: { target: "system" | "robot"; id: string; query: string; studioUrl: string; initial: GeometrySketch[] }) {
  const [state, action, pending] = useActionState(saveGeometry.bind(null, target, id, query), undefined);
  return (
    <form action={action} className="space-y-3">
      <GeometryPicker studioUrl={studioUrl} initial={initial} />
      {state?.error && <p className="text-bad">{state.error}</p>}
      <button className="btn-primary min-h-10 w-full justify-center active:scale-[0.98]" disabled={pending} {...costHint(CALL_COSTS.basepart)}>
        {pending ? "Saving…" : "Save Geometry"}
      </button>
    </form>
  );
}
