"use client";

import { useActionState, useState } from "react";
import { ROBOT_KINDS, type RobotKind } from "@/config/robotKinds";
import { competitionYear } from "@/lib/competitionYear";
import { createRobot } from "../actions";

// "+ New project" (Harel, 2026-12-13): Robot A, Robot B, a Project (its parts straight in it, no
// systems) or a Practice robot.
export function NewRobotForm() {
  const [state, action, pending] = useActionState(createRobot, undefined);
  const [kind, setKind] = useState<RobotKind>("robot_a");
  const project = kind === "project";
  return (
    <form action={action} className="panel max-w-lg space-y-4 p-6">
      <div>
        <div className="label">Kind *</div>
        <input type="hidden" name="kind" value={kind} />
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {ROBOT_KINDS.map((k) => (
            <button
              key={k.key}
              type="button"
              aria-pressed={kind === k.key}
              onClick={() => setKind(k.key)}
              className={`${kind === k.key ? "btn-primary" : "btn"} h-9 justify-center text-sm active:scale-[0.98]`}
            >
              {k.label}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-subtle">
          {project
            ? "A project has no systems: its parts come straight from its Onshape assembly."
            : kind === "prototypes"
              ? "A season's prototypes: each prototype is a system of its own; main assemblies (in its settings) combine some into a big prototype."
              : kind === "robot_a" ? "The competition robot: its parts can need spares." : "A robot with systems, like Robot A, without spares."}
        </p>
      </div>
      <div>
        <label className="label" htmlFor="name">
          Name *
        </label>
        <input id="name" name="name" required className="input" placeholder={project ? "e.g. Swerve test" : "e.g. Blitzer"} />
      </div>
      <div>
        <label className="label" htmlFor="year">
          Competition year *
        </label>
        <input id="year" name="year" type="number" required className="input tabular-nums" defaultValue={competitionYear()} />
      </div>
      <div>
        <label className="label" htmlFor="mainAssemblyUrl">
          {project ? "Onshape assembly URL (optional)" : "Main assembly URL (optional)"}
        </label>
        <input id="mainAssemblyUrl" name="mainAssemblyUrl" className="input" placeholder="https://…onshape.com/documents/…/w/…/e/…" />
        <p className="mt-1 text-xs text-subtle">{project ? "Its parts are read from this assembly with Update System." : "Used for the robot\u2019s thumbnail."}</p>
      </div>
      {state?.error && <p className="text-sm text-rose-700 dark:text-rose-300">{state.error}</p>}
      <button className="btn-primary active:scale-[0.98]" disabled={pending}>
        {pending ? "Creating…" : "Create project"}
      </button>
    </form>
  );
}
