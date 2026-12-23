"use client";

import { useActionState, useState, useTransition } from "react";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Popover } from "@/components/bom/Popover";
import { Icon } from "@/components/ui/Icon";
import { ROBOT_KINDS, ROBOT_PHASES, hasPhases, isProject, isPrototypes, type RobotKind, type RobotPhase } from "@/config/robotKinds";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { addPrototypeMain, deleteRobot, removePrototypeMain, renamePrototypeMain, setBuildProject, setRobotKind, setRobotOld, setRobotPhase, updateRobot, type FormState } from "../actions";
import { safeAction } from "@/lib/safeAction";

// The small gear in the corner of a robot card or system tile in the side panel.
export const GEAR_SMALL = "flex h-6 w-6 items-center justify-center rounded-md bg-surface/90 text-muted shadow-sm hover:text-fg";

// Edit mode's gear menu on a robot card: name, year, main assembly (the 3D model's
// source when no system is linked; a project's parts come from it), phase, whether it's the Build Team's, kind, Old and delete.
// A Prototypes entry has no phase and lists its main assemblies instead (Harel, 2026-12-20).
export function RobotSettings({
  robot,
  isAdmin,
  small = false,
}: {
  robot: { id: string; name: string; year: number; mainAssemblyUrl: string | null; folder: "old" | null; buildTeam: boolean; kind: RobotKind; phase: RobotPhase; mains?: { id: string; name: string }[] };
  isAdmin: boolean;
  small?: boolean;
}) {
  const [state, update, pending] = useActionState((_: FormState, formData: FormData): Promise<FormState> => safeAction(async () => (await updateRobot(robot.id, formData)) ?? {}), undefined);
  return (
    <Popover
      align="right"
      hideCaret
      triggerClassName={small ? GEAR_SMALL : "btn h-9 w-9 justify-center px-0"}
      trigger={
        <>
          <Icon name="gear" className={small ? "h-3.5 w-3.5" : undefined} />
          <span className="sr-only">Robot settings</span>
        </>
      }
    >
      {() => (
        <div className="space-y-3 p-1">
          <form action={update} className="space-y-2">
            <label className="label" htmlFor="robot-name">
              Name
            </label>
            <input id="robot-name" name="name" defaultValue={robot.name} required className="input" />
            <div>
              <label className="label" htmlFor="robot-year">
                Year
              </label>
              <input id="robot-year" name="year" type="number" defaultValue={robot.year} required className="input tabular-nums" />
            </div>
            <OnshapeLinkField
              id="robot-assembly"
              name="mainAssemblyUrl"
              label={isProject(robot.kind) ? "Onshape assembly (the project's parts)" : "Main assembly (3D view if no system is linked)"}
              value={robot.mainAssemblyUrl}
            />
            <SaveRow pending={pending} state={state} />
          </form>
          <BuildTeamButton robotId={robot.id} on={robot.buildTeam} />
          {/* The season's phase changes the dashboard's boxes (Harel, 2026-12-13). */}
          {hasPhases(robot.kind) && <Choice label="Phase" options={ROBOT_PHASES} value={robot.phase} cols={4} onPick={(p) => setRobotPhase(robot.id, p)} />}
          {isPrototypes(robot.kind) && <MainAssemblies robotId={robot.id} mains={robot.mains ?? []} />}
          <Choice label="Kind" options={ROBOT_KINDS} value={robot.kind} cols={2} onPick={(k) => setRobotKind(robot.id, k)} />
          <form action={setRobotOld.bind(null, robot.id, robot.folder !== "old")}>
            <button className="btn h-9 w-full justify-center text-xs active:scale-[0.98]" title="Old projects are left out of pickers and background work">
              {robot.folder === "old" ? "Move out of Old" : "Move to Old"}
            </button>
          </form>
          {isAdmin && (
            <ConfirmButton
              action={deleteRobot.bind(null, robot.id)}
              message={`Delete the robot "${robot.name}", all its systems and parts?`}
              body="It stays in Settings → Recently deleted for 30 days."
              className="btn-danger w-full justify-center"
            >
              Delete robot
            </ConfirmButton>
          )}
        </div>
      )}
    </Popover>
  );
}

// Marks the project the Build Team works on (Harel, 2026-12-23): it opens by itself for them and they
// ask an admin for any other (lib/projectAccess.ts). One at a time; pressed again, all are open.
function BuildTeamButton({ robotId, on }: { robotId: string; on: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className={`${on ? "btn-primary" : "btn"} h-9 w-full justify-center text-xs active:scale-[0.98]`}
      aria-pressed={on}
      disabled={pending}
      title={on ? "Press to open every project to the Build Team again" : "Opens by itself for the Build Team; they ask for the others"}
      onClick={() =>
        start(async () => {
          const r = await safeAction(async () => (await setBuildProject(robotId, !on)) ?? {});
          if (r?.error) toast(r.error, true);
        })
      }
    >
      {on ? "Build Team's project" : "Make it the Build Team's project"}
    </button>
  );
}

// A Prototypes entry's main assemblies (Harel, 2026-12-20): each combines the prototypes that tick it
// (in their own settings) into one big prototype in the 3D view. Renamed in place (saved when the
// field is left), removed with ×: its prototypes stand alone again.
function MainAssemblies({ robotId, mains }: { robotId: string; mains: { id: string; name: string }[] }) {
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<FormState>, after?: () => void) =>
    start(async () => {
      const r = await safeAction(async () => (await fn()) ?? {});
      if (r?.error) toast(r.error, true);
      else after?.();
    });
  return (
    <div className="space-y-1">
      <div className="label">Main assemblies</div>
      {mains.length === 0 && <p className="text-xs text-subtle">None yet: every prototype stands alone.</p>}
      {mains.map((m) => (
        <div key={m.id} className="flex items-center gap-1">
          <input
            aria-label="Main assembly name"
            defaultValue={m.name}
            className="input h-9 min-w-0 flex-1"
            onBlur={(e) => {
              const v = e.currentTarget.value.trim();
              if (v && v !== m.name) run(() => renamePrototypeMain(robotId, m.id, v));
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
          <button
            type="button"
            className="btn h-9 w-9 shrink-0 justify-center px-0 active:scale-[0.98]"
            disabled={pending}
            title={`Remove ${m.name}: its prototypes stand alone`}
            onClick={async () => {
              if (await askConfirm({ title: `Remove the main assembly "${m.name}"?`, body: "Its prototypes stand alone again.", confirm: "Remove", danger: true })) run(() => removePrototypeMain(robotId, m.id));
            }}
          >
            <span aria-hidden>×</span>
            <span className="sr-only">Remove {m.name}</span>
          </button>
        </div>
      ))}
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) run(() => addPrototypeMain(robotId, name), () => setName(""));
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New main assembly" aria-label="New main assembly name" className="input h-9 min-w-0 flex-1" />
        <button className="btn h-9 shrink-0 px-3 text-xs active:scale-[0.98]" disabled={pending || !name.trim()}>
          Add
        </button>
      </form>
    </div>
  );
}

// A row of buttons for one setting; the picked one is pressed. A refusal shows as a toast.
function Choice<K extends string>({ label, options, value, cols, onPick }: { label: string; options: readonly { key: K; label: string }[]; value: K; cols: number; onPick: (k: K) => Promise<FormState> }) {
  const [pending, start] = useTransition();
  return (
    <div>
      <div className="label">{label}</div>
      <div className={`grid gap-1 ${cols === 4 ? "grid-cols-4" : "grid-cols-2"}`}>
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            className={`${value === o.key ? "btn-primary" : "btn"} h-9 w-full justify-center px-1 text-xs active:scale-[0.98]`}
            disabled={pending || value === o.key}
            aria-pressed={value === o.key}
            onClick={() =>
              start(async () => {
                const r = await safeAction(async () => (await onPick(o.key)) ?? {});
                if (r?.error) toast(r.error, true);
              })
            }
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// An Onshape link input with a way to open the saved link and check it is the right one.
export function OnshapeLinkField({ id, name, label, value }: { id: string; name: string; label: string; value: string | null }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label className="label" htmlFor={id}>
          {label}
        </label>
        {value && (
          <a href={value} target="_blank" rel="noreferrer" className="text-xs text-accent-hover hover:underline">
            Open ↗
          </a>
        )}
      </div>
      <input id={id} name={name} defaultValue={value ?? ""} placeholder="https://…onshape.com/documents/…/e/…" className="input" />
    </div>
  );
}

export function SaveRow({ pending, state }: { pending: boolean; state: FormState }) {
  return (
    <>
      {state?.error && <p className="text-xs text-rose-500">{state.error}</p>}
      {state?.saved && !pending && <p className="text-xs text-subtle">Saved.</p>}
      <button className="btn-primary w-full justify-center" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </button>
    </>
  );
}
