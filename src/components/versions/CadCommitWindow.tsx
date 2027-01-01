"use client";

import { commitCadCost, costHint, costLabel } from "@/config/callCosts";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { Icon } from "@/components/ui/Icon";
import { useHelpTopic } from "@/components/tutorials/helpTopic";
import type { ModelKind } from "@/db/schema";
import { onlyMoved, type CadChange } from "@/lib/versions/cadDiff";
import type { Together } from "@/lib/versions/moves";
import { CadCommitComments } from "./CadCommitComments";
import { ChangePreviews } from "./ChangePreviews";
import type { CommitCheckRun } from "./commitChecks";
import { CommitWarnings, useCommitChecks } from "./CommitWarnings";
import { OneName } from "./OneName";
import type { OnModel } from "./onModel";
import { InFabCount, InFabWarning, useFabNow } from "./InFabWarning";

const CHIP: Record<string, { label: string; className: string }> = {
  modified: { label: "Changed", className: "bg-sky-500/15 text-info" },
  count: { label: "Count", className: "bg-amber-500/15 text-warn" },
  added: { label: "Added", className: "bg-emerald-500/15 text-ok" },
  removed: { label: "Removed", className: "bg-rose-500/15 text-bad" },
  moved: { label: "Moved", className: "bg-sky-500/15 text-info" },
};
const chipOf = (c: CadChange) => CHIP[onlyMoved(c) ? "moved" : c.change === "modified" && !c.geometry ? "count" : c.change];

type Props = {
  open: boolean;
  robotId: string;
  what: "CAD" | "Basepart";
  changes: CadChange[];
  together?: Together; // everything moved as one
  oneName?: string[];
  committing?: boolean;
  error?: string | null;
  // Absent: a version's Commit window shown again from the version tree (read-only, Harel 2026-11-17).
  onCommit?: (makeVersion: boolean, name: string) => void;
};
// The check being committed (owner: a system's id, or "robot"): new interferences and the weight
// change are worked out from it in the browser and shown as warnings (Harel, 2026-12-31).
export type CadCheck = { kind: ModelKind; owner: string; draftId: string };
export type CadCommitProps = Props & { title?: string; check?: CadCheck };

// Update CAD / Update Basepart's Commit window (Harel, 2026-11-13): the parts added, removed and
// changed in Onshape since the model's last update, each opening its Before → After 3D (from the
// stored files, no Onshape calls), then Commit, which makes this state the model's: as a new
// Onshape version when "Create version" is ticked, else as a sub-version ("V12 v1"). All or nothing.
export function CadCommitWindow({ onClose, title, check, ...rest }: CadCommitProps & { onClose: () => void }) {
  useHelpTopic("cad-commit", rest.open);
  const checks = useCommitChecks(rest.robotId, rest.onCommit ? check : undefined, rest.changes, !!rest.together, rest.open);
  return (
    <Dialog open={rest.open} onClose={onClose} title={title ?? `Update ${rest.what}: changes in Onshape`} width="w-[min(46rem,calc(100vw-2rem))]">
      <CadCommitBody {...rest} checks={checks} />
    </Dialog>
  );
}

// What's in it, also shown beside Onshape's own model (`onModel`).
export function CadCommitBody({ open, robotId, what, changes, together, oneName, committing = false, error = null, onCommit, checks, onModel }: Props & { checks: CommitCheckRun | null; onModel?: OnModel }) {
  const [makeVersion, setMakeVersion] = useState(false);
  const [name, setName] = useState("");
  // Parts of the same shape and amount that only sit somewhere else are one folded line: moving one
  // thing moves all that sits on it (Harel, 2026-12-31).
  const moved = changes.filter(onlyMoved);
  const listed = changes.filter((c) => !onlyMoved(c));
  const [own, setOwn] = useState<string | null>(null);
  const expanded = onModel ? onModel.open : own;
  const setExpanded = onModel ? onModel.onOpen : setOwn;
  // Not on a version's window shown again: what's in fab now has nothing to do with it.
  const { fab: inFab } = useFabNow({ robot: robotId }, open && !!onCommit && listed.length > 0);
  const source = (at: CadChange["before"]) => (at ? { url: `/api/robots/${robotId}/cad-preview?${new URLSearchParams({ file: at.file, k: at.k })}` } : null);
  const counts = (["modified", "count", "added", "removed", "moved"] as const)
    .map((k) => ({ k, n: changes.filter((c) => chipOf(c) === CHIP[k]).length }))
    .filter((c) => c.n > 0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        {counts.length ? (
          counts.map(({ k, n }) => (
            <span key={k} className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${CHIP[k].className}`}>
              <span className="font-mono">{n}</span> {CHIP[k].label.toLowerCase()}
            </span>
          ))
        ) : (
          <span>{onCommit ? "No part changed since the last update." : "No part changed in this version."}</span>
        )}
        <InFabCount n={listed.filter((c) => inFab.has(c.key)).length} />
      </div>

      <OneName names={oneName} onShow={onModel?.name} />

      {/* Warnings only: Commit never waits for them. */}
      <CommitWarnings run={checks} onModel={onModel} />
      {onCommit && <CadCommitComments robotId={robotId} model={what === "CAD" ? "final" : "basepart"} keys={listed.map((c) => c.key)} />}

      {onCommit && (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          onCommit(makeVersion, makeVersion ? name : "");
        }}
      >
        <label className="flex items-start gap-3 text-sm pointer-coarse:min-h-9">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={makeVersion} onChange={(e) => setMakeVersion(e.target.checked)} />
          <span>
            <span className="font-semibold">Create version</span>
            <span className="block text-xs text-subtle">
              {makeVersion ? "Makes a new Onshape version of this state." : "Off: a sub-version of the newest Onshape version (like “V12 v1”), with no new Onshape version."}
            </span>
          </span>
        </label>
        {makeVersion && (
          <label className="block">
            <span className="label">Version name (optional)</span>
            <input className="input" value={name} maxLength={120} placeholder="The next V number" onChange={(e) => setName(e.target.value)} />
          </label>
        )}
        <button type="submit" className="btn-primary h-11 w-full justify-center text-base" disabled={committing || (!changes.length && !makeVersion)} {...costHint(commitCadCost(listed.length, makeVersion))}>
          {committing ? "Committing…" : `Commit ${what === "CAD" ? "CAD" : "Basepart"}`}
        </button>
        {/* What the commit spends, in sight and not only on hover (Harel, 2026-12-19). */}
        <p className="text-center text-xs text-subtle tabular-nums">{costLabel(commitCadCost(listed.length, makeVersion))}</p>
        {error && <p className="text-sm text-bad">{error}</p>}
      </form>
      )}

      {moved.length > 0 && <MovedParts moved={moved} together={together} onModel={onModel} />}

      {listed.length > 0 && (
        <ul className={`space-y-2 ${onModel ? "" : "max-h-[50dvh] overflow-y-auto pr-1"}`}>
          {listed.map((c) => {
            const isOpen = expanded === c.key;
            const chip = chipOf(c);
            const fab = inFab.get(c.key);
            return (
              <li key={`${c.change}:${c.key}`} className={`panel overflow-hidden ${fab ? "border-2 border-red-600" : ""}`}>
                {fab && <InFabWarning fab={fab} next="Fab works from the BOM: this change gets there only after Update BOM." />}
                <button type="button" onClick={() => setExpanded(isOpen ? null : c.key)} aria-expanded={isOpen} className="press flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-raised pointer-coarse:min-h-11">
                  <span translate="no" dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold">
                    {c.name}
                  </span>
                  {c.count && (
                    <span className="text-xs text-subtle tabular-nums">
                      ×{c.count.from} → ×{c.count.to}
                    </span>
                  )}
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${chip.className}`}>{chip.label}</span>
                  <Icon name="chevron" className={`h-4 w-4 text-subtle transition-transform ${isOpen ? "rotate-90" : ""}`} />
                </button>
                {isOpen && (
                  <div className="space-y-2 border-t border-line px-3 py-3 text-sm">
                    {c.geometry && <p className="text-fg">{c.note && c.note !== "Moved" ? onModel ? "No shape was stored for this part before, so it can't be compared." : "No shape was stored for this part before, so it can't be compared: check Before → After." : "The part’s shape changed."}</p>}
                    {onModel ? onModel.view : <ChangePreviews name={c.name} before={source(c.before)} after={source(c.after)} label={c.before ? "Removed" : "Added"} />}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const far = (mm: number) => (mm < 10 ? mm.toFixed(1) : Math.round(mm).toString());

// "6 parts only moved", a press lists them. A whole system shifted is said once, with no list.
function MovedParts({ moved, together, onModel }: { moved: CadChange[]; together?: Together; onModel?: OnModel }) {
  const [open, setOpen] = useState(false);
  if (together)
    return (
      <div className="panel px-3 py-2 text-sm">
        <p className="font-semibold tabular-nums">{together.mm === null ? "Everything moved together" : `Everything moved ${far(together.mm)} mm together`}</p>
        <p className="text-xs text-subtle">Only parts in here are checked against each other. The Design check on the CAD page finds overlaps with other systems.</p>
      </div>
    );
  return (
    <div className="panel overflow-hidden">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="press flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-raised pointer-coarse:min-h-11">
        <span className="min-w-0 flex-1 text-sm font-semibold tabular-nums">{moved.length === 1 ? "1 part only moved" : `${moved.length} parts only moved`}</span>
        <Icon name="chevron" className={`h-4 w-4 text-subtle transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <ul className={`border-t border-line py-1 text-sm ${onModel ? "" : "max-h-[30dvh] overflow-y-auto"}`}>
          {moved.map((c) => (
            <li key={c.key}>
              <MovedRow onPress={onModel && (() => onModel.onOpen(onModel.open === c.key ? null : c.key))}>
                <span translate="no" dir="auto" className="min-w-0 flex-1 break-words">{c.name}</span>
                {/* Some of its copies, or all of them. */}
                {c.copies && c.copies.of > 1 && <span className="shrink-0 font-mono text-xs text-subtle tabular-nums">{c.copies.moved < c.copies.of ? `${c.copies.moved}/${c.copies.of}` : `×${c.copies.of}`}</span>}
              </MovedRow>
              {onModel?.open === c.key && <div className="px-3 pb-2">{onModel.view}</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MovedRow({ onPress, children }: { onPress?: () => void; children: React.ReactNode }) {
  const cls = "flex w-full items-center gap-2 px-3 py-1 text-left";
  return onPress ? (
    <button type="button" onClick={onPress} className={`${cls} min-h-8 hover:bg-raised`}>
      {children}
    </button>
  ) : (
    <div className={cls}>{children}</div>
  );
}
