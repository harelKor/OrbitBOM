"use client";

import { commitCadCost, costHint, costLabel } from "@/config/callCosts";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { Icon } from "@/components/ui/Icon";
import { useHelpTopic } from "@/components/tutorials/helpTopic";
import type { ModelKind } from "@/db/schema";
import type { CadChange } from "@/lib/versions/cadDiff";
import { ChangePreviews } from "./ChangePreviews";
import { CommitWarnings, useCommitChecks } from "./CommitWarnings";
import { OneName } from "./OneName";
import { InFabCount, InFabWarning, useFabNow } from "./InFabWarning";

const CHIP: Record<string, { label: string; className: string }> = {
  modified: { label: "Changed", className: "bg-sky-500/15 text-sky-600" },
  count: { label: "Count", className: "bg-amber-500/15 text-amber-600" },
  added: { label: "Added", className: "bg-emerald-500/15 text-emerald-600" },
  removed: { label: "Removed", className: "bg-rose-500/15 text-rose-600" },
};
const chipOf = (c: CadChange) => CHIP[c.change === "modified" && !c.geometry ? "count" : c.change];

// Update CAD / Update Basepart's Commit window (Harel, 2026-11-13): the parts added, removed and
// changed in Onshape since the model's last update, each opening its Before → After 3D (from the
// stored files, no Onshape calls), then Commit, which makes this state the model's: as a new
// Onshape version when "Create version" is ticked, else as a sub-version ("V12 v1"). All or nothing.
export function CadCommitWindow({
  open,
  onClose,
  robotId,
  what,
  changes,
  oneName,
  committing = false,
  error = null,
  onCommit,
  title,
  check,
}: {
  open: boolean;
  onClose: () => void;
  robotId: string;
  what: "CAD" | "Basepart";
  changes: CadChange[];
  oneName?: string[];
  committing?: boolean;
  error?: string | null;
  // Absent: a version's Commit window shown again from the version tree (read-only, Harel 2026-11-17).
  onCommit?: (makeVersion: boolean, name: string) => void;
  title?: string;
  // The check being committed (owner: a system's id, or "robot"): new interferences and the weight
  // change are worked out from it in the browser and shown as warnings (Harel, 2026-12-31).
  check?: { kind: ModelKind; owner: string; draftId: string };
}) {
  useHelpTopic("cad-commit", open);
  const [makeVersion, setMakeVersion] = useState(false);
  const [name, setName] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  // Not on a version's window shown again: what's in fab now has nothing to do with it.
  const { fab: inFab } = useFabNow({ robot: robotId }, open && !!onCommit && changes.length > 0);
  const checks = useCommitChecks(robotId, onCommit ? check : undefined, changes, open);
  const source = (at: CadChange["before"]) => (at ? { url: `/api/robots/${robotId}/cad-preview?${new URLSearchParams({ file: at.file, k: at.k })}` } : null);
  const counts = (["modified", "count", "added", "removed"] as const)
    .map((k) => ({ k, n: changes.filter((c) => chipOf(c) === CHIP[k]).length }))
    .filter((c) => c.n > 0);
  return (
    <Dialog open={open} onClose={onClose} title={title ?? `Update ${what}: changes in Onshape`} width="w-[min(46rem,calc(100vw-2rem))]">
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
          <InFabCount n={changes.filter((c) => inFab.has(c.key)).length} />
        </div>

        <OneName names={oneName} />

        {/* Warnings only: Commit never waits for them. */}
        <CommitWarnings run={checks} />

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
          <button type="submit" className="btn-primary h-11 w-full justify-center text-base" disabled={committing || (!changes.length && !makeVersion)} {...costHint(commitCadCost(changes.length, makeVersion))}>
            {committing ? "Committing…" : `Commit ${what === "CAD" ? "CAD" : "Basepart"}`}
          </button>
          {/* What the commit spends, in sight and not only on hover (Harel, 2026-12-19). */}
          <p className="text-center text-xs text-subtle tabular-nums">{costLabel(commitCadCost(changes.length, makeVersion))}</p>
          {error && <p className="text-sm text-rose-600">{error}</p>}
        </form>
        )}

        {changes.length > 0 && (
          <ul className="max-h-[50dvh] space-y-2 overflow-y-auto pr-1">
            {changes.map((c) => {
              const isOpen = expanded === c.key;
              const chip = chipOf(c);
              const fab = inFab.get(c.key);
              return (
                <li key={`${c.change}:${c.key}`} className={`panel overflow-hidden ${fab ? "border-2 border-red-600" : ""}`}>
                  {fab && <InFabWarning fab={fab} next="Fab works from the BOM: this change gets there only after Update BOM." />}
                  <button type="button" onClick={() => setExpanded(isOpen ? null : c.key)} aria-expanded={isOpen} className="press flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-raised pointer-coarse:min-h-11">
                    <span translate="no" className="min-w-0 flex-1 truncate text-sm font-semibold">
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
                      {c.geometry && <p className="text-fg">{c.note ? "No shape was stored for this part before, so it can't be compared: check Before → After." : "The part’s shape changed."}</p>}
                      <ChangePreviews name={c.name} before={source(c.before)} after={source(c.after)} label={c.before ? "Removed" : "Added"} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
