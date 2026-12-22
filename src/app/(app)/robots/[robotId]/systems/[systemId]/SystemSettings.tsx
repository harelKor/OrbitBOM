"use client";

import { useActionState, useState, useTransition } from "react";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Popover } from "@/components/bom/Popover";
import { Checkbox } from "@/components/ui/Checkbox";
import { Icon } from "@/components/ui/Icon";
import { deleteSystem, setPrototypeMain, updateSystem, type FormState } from "../../../actions";
import { toast } from "@/components/ui/Toaster";
import { GEAR_SMALL, OnshapeLinkField, SaveRow } from "../../RobotSettings";
import { safeAction } from "@/lib/safeAction";

// Edit mode's gear menu on a system tile: name, Onshape assembly, follow its versions, delete. On a
// Prototypes entry (`mains` set) also which main assembly the prototype is part of.
export function SystemSettings({
  robotId,
  system,
  mains,
  isAdmin,
  small = false,
}: {
  robotId: string;
  system: { id: string; name: string; assemblyUrl: string | null; studio?: boolean; followVersions?: boolean; main?: string | null };
  mains?: { id: string; name: string }[];
  isAdmin: boolean;
  small?: boolean;
}) {
  const [state, update, pending] = useActionState(
    (prev: FormState, formData: FormData): Promise<FormState> => safeAction(async () => (await updateSystem(system.id, prev, formData)) ?? {}),
    undefined,
  );
  const [follow, setFollow] = useState(!!system.followVersions);
  return (
    <Popover
      align="right"
      hideCaret
      triggerClassName={small ? GEAR_SMALL : "btn h-9 w-9 justify-center px-0"}
      trigger={
        <>
          <Icon name="gear" className={small ? "h-3.5 w-3.5" : undefined} />
          <span className="sr-only">System settings</span>
        </>
      }
    >
      {() => (
        <div className="space-y-3 p-1">
          <form action={update} className="space-y-2">
            <label className="label" htmlFor="system-name">
              Name
            </label>
            <input id="system-name" name="name" defaultValue={system.name} required className="input" />
            <OnshapeLinkField id="system-assembly" name="assemblyUrl" label={system.studio ? "Onshape Part Studio" : "Onshape assembly"} value={system.assemblyUrl} />
            <input type="hidden" name="followVersions" value={follow ? "1" : ""} />
            <Checkbox checked={follow} onChange={setFollow}>
              <span>
                Follow Onshape versions
                <span className="block text-xs text-muted">Changes show up when the CAD document gets a new version, not on every edit.</span>
              </span>
            </Checkbox>
            <SaveRow pending={pending} state={state} />
          </form>
          {mains && <MainChoice systemId={system.id} mains={mains} value={system.main ?? null} />}
          {isAdmin && (
            <ConfirmButton
              action={deleteSystem.bind(null, robotId, system.id)}
              message={`Delete the ${mains ? "prototype" : "system"} "${system.name}" and all its parts?`}
              body="It stays in Settings → Recently deleted for 30 days."
              className="btn-danger w-full justify-center"
            >
              {mains ? "Delete prototype" : "Delete system"}
            </ConfirmButton>
          )}
        </div>
      )}
    </Popover>
  );
}

// A checkbox per main assembly of the Prototypes entry (Harel, 2026-12-20): ticked = this prototype
// is part of that big prototype in the 3D view; none ticked = it stands alone beside them. One at
// most, so ticking one unticks the other. Saved at once.
function MainChoice({ systemId, mains, value }: { systemId: string; mains: { id: string; name: string }[]; value: string | null }) {
  const [main, setMain] = useState(value);
  const [pending, start] = useTransition();
  const pick = (id: string | null) =>
    !pending &&
    start(async () => {
      const before = main;
      setMain(id);
      const r = await safeAction(async () => (await setPrototypeMain(systemId, id)) ?? {});
      if (r?.error) {
        setMain(before);
        toast(r.error, true);
      }
    });
  return (
    <div className="space-y-1">
      <div className="label">Main assembly</div>
      {mains.length === 0 && <p className="text-xs text-subtle">No main assemblies yet: add one in the Prototypes entry&apos;s settings.</p>}
      {mains.map((m) => (
        <Checkbox key={m.id} checked={main === m.id} onChange={(on) => pick(on ? m.id : null)}>
          <span>Part of {m.name}</span>
        </Checkbox>
      ))}
    </div>
  );
}
