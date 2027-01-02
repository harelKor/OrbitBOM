"use client";

import { commitCadCost, costHint, costLabel } from "@/config/callCosts";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { Icon } from "@/components/ui/Icon";
import { useHelpTopic } from "@/components/tutorials/helpTopic";
import type { ModelKind } from "@/db/schema";
import { signedWeight } from "@/lib/check/commit";
import { COLOR } from "@/lib/panel/changesDrawn";
import { onlyMoved, type CadChange } from "@/lib/versions/cadDiff";
import type { Together } from "@/lib/versions/moves";
import { CadCommitComments } from "./CadCommitComments";
import { ChangePreviews } from "./ChangePreviews";
import type { CommitCheckRun } from "./commitChecks";
import { CommitWarnings, useCommitChecks } from "./CommitWarnings";
import { OneName } from "./OneName";
import type { OnModel } from "./onModel";
import { InFabCount, InFabWarning, useFabNow } from "./InFabWarning";

// What happened to a part, in the colour it's drawn in over Onshape's model. A count says itself ("×4 → ×6"): its
// new copies are green there, the gone ones red.
type Kind = { label: string; dot: string };
const KIND = {
  modified: { label: "Changed", dot: COLOR.changed },
  more: { label: "Count", dot: COLOR.added },
  fewer: { label: "Count", dot: COLOR.removed },
  added: { label: "Added", dot: COLOR.added },
  removed: { label: "Removed", dot: COLOR.removed },
  moved: { label: "Moved", dot: COLOR.moved },
} satisfies Record<string, Kind>;
const kindOf = (c: CadChange): Kind => (onlyMoved(c) ? KIND.moved : c.change !== "modified" ? KIND[c.change] : c.geometry || !c.count ? KIND.modified : c.count.to > c.count.from ? KIND.more : KIND.fewer);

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

// What's in it, also shown beside Onshape's own model (`onModel`), in the order it's read (Harel, 2027-01-02): what
// changed, what to look at, and Commit, always in sight under them. Each thing is said once.
export function CadCommitBody({ open, robotId, what, changes, together, oneName, committing = false, error = null, onCommit, checks, onModel }: Props & { checks: CommitCheckRun | null; onModel?: OnModel }) {
  const [makeVersion, setMakeVersion] = useState(false);
  const [name, setName] = useState("");
  // Parts of the same shape and amount that only sit somewhere else are one folded line: moving one
  // thing moves all that sits on it (Harel, 2026-12-31). A single one is a line like the others.
  const moved = changes.filter(onlyMoved);
  const fold = !!together || moved.length > 1;
  const listed = changes.filter((c) => !onlyMoved(c));
  const rows = fold ? listed : [...listed, ...moved];
  const [own, setOwn] = useState<string | null>(null);
  const expanded = onModel ? onModel.open : own;
  const setExpanded = onModel ? onModel.onOpen : setOwn;
  // Not on a version's window shown again: what's in fab now has nothing to do with it.
  const { fab: inFab } = useFabNow({ robot: robotId }, open && !!onCommit && listed.length > 0);
  const source = (at: CadChange["before"]) => (at ? { url: `/api/robots/${robotId}/cad-preview?${new URLSearchParams({ file: at.file, k: at.k })}` } : null);
  const grams = new Map(checks && "weight" in checks ? (checks.weight.parts ?? []).map((p) => [p.key, p.g]) : []);
  const cost = commitCadCost(listed.length, makeVersion);
  const edge = onModel ? "-mx-4 -mb-4 px-4" : "-mx-5 -mb-5 px-5";
  return (
    <div className="space-y-4">
      {changes.length ? (
        <section className="space-y-1.5">
          <div className="flex min-h-7 items-center gap-2">
            <h3 className="text-sm font-semibold">What changed</h3>
            <InFabCount n={listed.filter((c) => inFab.has(c.key)).length} />
            {onModel?.head}
          </div>
          <ul className="panel divide-y divide-line overflow-hidden">
            {rows.map((c) => {
              const isOpen = expanded === c.key;
              const kind = kindOf(c);
              const fab = inFab.get(c.key);
              const opens = !!onModel || !onlyMoved(c);
              const g = grams.get(c.key);
              const line = (
                <>
                  <span className="size-2.5 shrink-0 rounded-sm" style={{ background: kind.dot }} />
                  <span translate="no" dir="auto" title={c.name} className="min-w-0 flex-1 truncate text-sm font-semibold">
                    {c.name}
                  </span>
                  {g !== undefined && Math.round(Math.abs(g)) >= 1 && <span className="shrink-0 text-xs text-muted tabular-nums">{signedWeight(g)}</span>}
                  <span className="shrink-0 text-xs font-semibold text-fg-2 tabular-nums">{c.count && !c.geometry ? `×${c.count.from} → ×${c.count.to}` : kind.label}</span>
                </>
              );
              const cls = "flex w-full items-center gap-2.5 px-3 py-2 text-left pointer-coarse:min-h-11";
              return (
                <li key={`${c.change}:${c.key}`} className={fab ? "border-2 border-red-600" : ""}>
                  {fab && <InFabWarning fab={fab} next="Fab works from the BOM: this change gets there only after Update BOM." />}
                  {opens ? (
                    <button type="button" onClick={() => setExpanded(isOpen ? null : c.key)} aria-expanded={isOpen} className={`press ${cls} ${isOpen && onModel ? "bg-accent/15" : "hover:bg-raised"}`}>
                      {line}
                      <Icon name="chevron" className={`h-4 w-4 shrink-0 text-subtle transition-transform ${isOpen ? "rotate-90" : ""}`} />
                    </button>
                  ) : (
                    <div className={cls}>{line}</div>
                  )}
                  {isOpen && (
                    <div className="space-y-2 border-t border-line px-3 py-3 text-sm">
                      {c.geometry && c.count && <p className="tabular-nums">{`×${c.count.from} → ×${c.count.to}`}</p>}
                      {c.geometry && c.note && c.note !== "Moved" && <p className="text-fg">{onModel ? "No shape was stored for this part before, so it can't be compared." : "No shape was stored for this part before, so it can't be compared: check Before → After."}</p>}
                      {onModel ? onModel.view : <ChangePreviews name={c.name} before={source(c.before)} after={source(c.after)} label={c.before ? "Removed" : "Added"} />}
                    </div>
                  )}
                </li>
              );
            })}
            {fold && moved.length > 0 && <MovedParts moved={moved} together={together} onModel={onModel} />}
          </ul>
          {onModel?.note}
        </section>
      ) : (
        <p className="text-sm text-muted">{onCommit ? "No part changed since the last update." : "No part changed in this version."}</p>
      )}

      <OneName names={oneName} onShow={onModel?.name} />

      {/* Warnings only: Commit never waits for them. */}
      <CommitWarnings run={checks} onModel={onModel} />
      {onCommit && <CadCommitComments robotId={robotId} model={what === "CAD" ? "final" : "basepart"} keys={listed.map((c) => c.key)} />}

      {onCommit && (
        <form
          className={`sticky bottom-0 z-10 space-y-2 border-t border-line py-3 ${onModel ? "bg-ink" : "bg-surface"} ${edge}`}
          onSubmit={(e) => {
            e.preventDefault();
            onCommit(makeVersion, makeVersion ? name : "");
          }}
        >
          <label className="flex items-center gap-2.5 text-sm pointer-coarse:min-h-9" title={makeVersion ? "Makes a new Onshape version of this state." : "Off: a sub-version of the newest Onshape version (like “V12 v1”), with no new Onshape version."}>
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={makeVersion} onChange={(e) => setMakeVersion(e.target.checked)} />
            <span className="font-semibold">Create version</span>
            {!makeVersion && <span className="min-w-0 truncate text-xs text-subtle">Off: saved like “V12 v1”</span>}
          </label>
          {makeVersion && <input className="input" value={name} maxLength={120} aria-label="Version name (optional)" placeholder="Name (optional): the next V number" onChange={(e) => setName(e.target.value)} />}
          <button type="submit" className="btn-primary h-11 w-full justify-center text-base" disabled={committing || (!changes.length && !makeVersion)} {...costHint(cost)}>
            {committing ? "Committing…" : `Commit ${what === "CAD" ? "CAD" : "Basepart"}`}
          </button>
          {/* What the commit spends, in sight and not only on hover (Harel, 2026-12-19). */}
          <p className="text-center text-xs text-subtle tabular-nums">
            {onModel && <><span>As</span> <b translate="no" className="font-medium text-fg-2">{onModel.me}</b> · </>}
            <span>{costLabel(cost)}</span>
          </p>
          {error && <p className="text-sm text-bad">{error}</p>}
        </form>
      )}
    </div>
  );
}

const far = (mm: number) => (mm < 10 ? mm.toFixed(1) : Math.round(mm).toString());
const MovedDot = () => <span className="size-2.5 shrink-0 rounded-sm" style={{ background: COLOR.moved }} />;

// "6 parts only moved", a press lists them. A whole system shifted is said once, with no list.
function MovedParts({ moved, together, onModel }: { moved: CadChange[]; together?: Together; onModel?: OnModel }) {
  const [open, setOpen] = useState(false);
  if (together)
    return (
      <li className="px-3 py-2 text-sm">
        <p className="flex items-center gap-2.5 font-semibold tabular-nums">
          <MovedDot />
          {together.mm === null ? "Everything moved together" : `Everything moved ${far(together.mm)} mm together`}
        </p>
        <p className="ps-5 text-xs text-subtle">Only parts in here are checked against each other. The Design check on the CAD page finds overlaps with other systems.</p>
      </li>
    );
  return (
    <li>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="press flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-raised pointer-coarse:min-h-11">
        <MovedDot />
        <span className="min-w-0 flex-1 text-sm font-semibold tabular-nums">{`${moved.length} parts only moved`}</span>
        <Icon name="chevron" className={`h-4 w-4 text-subtle transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <ul className={`border-t border-line py-1 text-sm ${onModel ? "" : "max-h-[30dvh] overflow-y-auto"}`}>
          {moved.map((c) => (
            <li key={c.key}>
              <MovedRow on={onModel?.open === c.key} onPress={onModel && (() => onModel.onOpen(onModel.open === c.key ? null : c.key))}>
                <span translate="no" dir="auto" className="min-w-0 flex-1 break-words">{c.name}</span>
                {/* Some of its copies, or all of them. */}
                {c.copies && c.copies.of > 1 && <span className="shrink-0 font-mono text-xs text-subtle tabular-nums">{c.copies.moved < c.copies.of ? `${c.copies.moved}/${c.copies.of}` : `×${c.copies.of}`}</span>}
              </MovedRow>
              {onModel?.open === c.key && <div className="px-3 pb-2 ps-8">{onModel.view}</div>}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function MovedRow({ on, onPress, children }: { on?: boolean; onPress?: () => void; children: React.ReactNode }) {
  const cls = "flex w-full items-center gap-2 py-1 ps-8 pe-3 text-left";
  return onPress ? (
    <button type="button" onClick={onPress} className={`${cls} min-h-8 ${on ? "bg-accent/15" : "hover:bg-raised"}`}>
      {children}
    </button>
  ) : (
    <div className={cls}>{children}</div>
  );
}
