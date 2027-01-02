"use client";

import { CALL_COSTS, commitBomCost, costHint, costLabel } from "@/config/callCosts";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { useHelpTopic } from "@/components/tutorials/helpTopic";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { machineName } from "@/config/machines";
import type { VersionChange } from "@/db/schema";
import type { FabNow, OrderNow } from "@/app/api/fab-now/route";
import type { Draft } from "@/lib/versions/detect";
import { ChangePreviews } from "./ChangePreviews";
import { InFabCount, InFabWarning, OnOrderNote, useFabNow } from "./InFabWarning";
import { OldPiecesQuestion } from "./OldPieces";
import { OneName } from "./OneName";
import type { OnModel } from "./onModel";
import type { PiecesAnswer } from "@/lib/versions/fabUpdate";

const CHANGE_CHIP: Record<VersionChange["change"] | "props", { label: string; className: string }> = {
  added: { label: "Added", className: "bg-emerald-500/15 text-ok" },
  modified: { label: "Modified", className: "bg-sky-500/15 text-info" },
  props: { label: "Properties", className: "bg-amber-500/15 text-warn" },
  removed: { label: "Removed", className: "bg-rose-500/15 text-bad" },
};

const FIELD_NAMES: Record<string, string> = {
  onshapeName: "Name",
  description: "Description",
  material: "Material",
  onshapeMaterial: "Onshape material",
  quantity: "Quantity",
  preProcess: "Pre-process",
  process1: "Process 1",
  process2: "Process 2",
};
const PROCESS_FIELDS = new Set(["preProcess", "process1", "process2"]);

function shown(field: string, value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if (PROCESS_FIELDS.has(field)) return machineName(String(value));
  return String(value);
}

// One part number on two different shapes: a warning only, it never blocks the commit or release
// (Harel, 2026-11-20).
const COLLISION_HINT = "Another part in this BOM has the same part number but a different shape. Rename one in Onshape.";
function CollisionBadge() {
  return (
    <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white" title={COLLISION_HINT}>
      Name collision
    </span>
  );
}

// A change that is only Onshape fields (material, processes, quantity…) and not the shape.
const kindOf = (c: VersionChange) => (c.change === "modified" && !c.geometry ? "props" : c.change);

// A CAD Review comment still to act on (Open, On it) the commit can set To check.
export type CommitComment = { id: string; body: string; partName: string | null; author: string | null; createdAt: string };

type Props = {
  open: boolean;
  systemId: string;
  draft: Draft;
  thumbs: Record<string, string | null>;
  canCommit: boolean;
  committing: boolean;
  error: string | null;
  // `pieces`: what to do with the ones already made at the old shape, by part id.
  // `update3d`: the 3D views and pictures move to this version too (Harel, 2026-11-11).
  onCommit: (name: string, only?: string, tick?: string[], update3d?: boolean, pieces?: Record<string, PiecesAnswer>) => void;
  comments?: CommitComment[];
  past?: boolean; // a committed version's window shown again from the CAD tree (Harel, 2026-11-17)
};
export type CommitProps = Props & { title?: string };

// The Commit Changes window (plan/system-versioning.md §7): what changed in the Manufacture
// assembly, a name for the version, and Commit. Each part's box opens its Before → After 3D
// preview and can commit that part alone. In View mode it is read-only. With open CAD Review
// comments, a panel on the right ticks them off with this version (Harel, 2026-11-08).
export function CommitWindow({ onClose, title = "Changes in Onshape", ...rest }: CommitProps & { onClose: () => void }) {
  useHelpTopic("commit", rest.open);
  return (
    <Dialog open={rest.open} onClose={onClose} title={title} width={rest.comments?.length ? "w-[min(68rem,calc(100vw-2rem))]" : "w-[min(46rem,calc(100vw-2rem))]"}>
      <CommitBody {...rest} />
    </Dialog>
  );
}

// What's in it, also shown beside Onshape's own model (`onModel`): the comments are then under the changes.
export function CommitBody({ open, systemId, draft, thumbs, canCommit, committing, error, onCommit, comments = [], past = false, onModel }: Props & { onModel?: OnModel }) {
  const [tick, setTick] = useState<Set<string>>(() => new Set());
  const ticked = [...tick].filter((id) => comments.some((c) => c.id === id));
  const side = comments.length > 0 && !onModel;
  // The site version's name and the Onshape version's description. Onshape names the version
  // itself: "V<next> BOM release" (lib/versions/onshapeName.ts).
  const [name, setName] = useState(draft.name ?? "");
  // Update 3D views too, or only the BOM and its export files, which saves the 3D export's
  // calls when the Build team only needs the right files (Harel, 2026-11-11).
  const [update3d, setUpdate3d] = useState(true);
  const [own, setOwn] = useState<string | null>(null);
  const expanded = onModel ? onModel.open : own;
  const setExpanded = onModel ? onModel.onOpen : setOwn;
  const { fab: inFab, made, orders } = useFabNow({ system: systemId }, open && !past);
  // A finished part whose shape changes: its pieces are asked about; no answer leaves the red tag.
  const [pieces, setPieces] = useState<Record<string, PiecesAnswer>>({});
  const madeOf = (c: VersionChange) => (c.partId && c.geometry && c.change === "modified" && canCommit && !past ? (made.get(c.partId) ?? 0) : 0);
  const fabOf = (c: VersionChange) => (c.partId && !past ? inFab.get(c.partId) : undefined);
  const orderOf = (c: VersionChange) => (c.partId && !past && (c.change === "removed" || c.fields.quantity) ? orders.get(c.partId) : undefined);
  const counts = (["modified", "props", "added", "removed"] as const)
    .map((k) => ({ k, n: draft.changes.filter((c) => kindOf(c) === k).length }))
    .filter((c) => c.n > 0);

  return (
    <div className={side ? "grid gap-4 md:grid-cols-[minmax(0,1fr)_18rem]" : ""}>
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        {draft.onshape && <span className="rounded-full bg-accent/10 px-2 py-0.5 font-mono text-xs font-semibold text-accent">Onshape {draft.onshape}</span>}
        <span>Found <LocalTime at={new Date(draft.detectedAt).toISOString()} /></span>
        {counts.map(({ k, n }) => (
          <span key={k} className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${CHANGE_CHIP[k].className}`}>
            <span className="font-mono">{n}</span> {CHANGE_CHIP[k].label.toLowerCase()}
          </span>
        ))}
        <InFabCount n={draft.changes.filter(fabOf).length} />
      </div>

      {draft.collisions?.length > 0 && (
        <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-fg" title={COLLISION_HINT}>
          <span className="font-semibold text-bad">Name collision:</span> <span className="font-mono tabular-nums">{draft.collisions.join(", ")}</span>{" "}
          {draft.collisions.length === 1 ? "is" : "are each"} on two different shapes. You can still commit; rename one in Onshape.
        </p>
      )}

      <OneName names={draft.oneName} onShow={onModel?.name} />

      {canCommit ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onCommit(name, undefined, ticked, update3d, pieces);
          }}
        >
          <label className="min-w-48 flex-1">
            <span className="label">What changed (optional)</span>
            <input className="input" value={name} maxLength={120} placeholder="e.g. Shorter intake arm" onChange={(e) => setName(e.target.value)} />
            <span className="mt-1 block text-xs text-subtle">
              {draft.onshape ? (
                <>
                  The BOM goes on <span className="font-mono tabular-nums">{draft.onshape}</span>.
                </>
              ) : (
                <>Onshape gets a version named “V… BOM release”{name.trim() ? " with this as its description" : ""}.</>
              )}
            </span>
          </label>
          <label className="flex w-full items-start gap-2 text-sm pointer-coarse:min-h-9">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={update3d} onChange={(e) => setUpdate3d(e.target.checked)} />
            <span>
              Update the 3D views and pictures too
              <span className="block text-xs text-subtle">Off: only the BOM and the export files the Build team downloads move. Saves Onshape calls.</span>
            </span>
          </label>
          <button type="submit" className="btn-primary" disabled={committing} {...costHint(commitBomCost(draft.changes.length, update3d))}>
            {committing ? "Committing…" : ticked.length ? `Commit · ${ticked.length} to check` : "Commit changes"}
          </button>
          {/* What the commit spends, in sight and not only on hover (Harel, 2026-12-19). */}
          <span className="w-full text-xs text-subtle tabular-nums">
            Commit: {costLabel(commitBomCost(draft.changes.length, update3d))}
            {onModel && <> · <span>As</span> <b translate="no" className="font-medium text-fg-2">{onModel.me}</b></>}
          </span>
        </form>
      ) : (
        <p className="rounded-md border border-line bg-raised px-3 py-2 text-sm text-muted">The CAD Team commits these changes to the BOM.</p>
      )}
      {error && <p className="text-sm text-bad">{error}</p>}

      <ul className={`space-y-2 ${onModel ? "" : "max-h-[55dvh] overflow-y-auto pr-1"}`}>
        {draft.changes.map((c) => (
          <ChangeBox
            key={`${c.change}:${c.key}`}
            systemId={systemId}
            before={c.partId && c.change !== "added" ? { side: "before", partId: c.partId } : null}
            after={c.change !== "removed" ? { side: "after", draftId: draft.id, key: c.key } : null}
            change={c}
            thumb={c.partId ? (thumbs[c.partId] ?? null) : null}
            open={expanded === c.key}
            view={onModel?.view}
            onToggle={() => setExpanded(expanded === c.key ? null : c.key)}
            onCommit={canCommit ? () => onCommit(name, c.key, ticked, update3d, pieces) : undefined}
            committing={committing}
            fab={fabOf(c)}
            order={orderOf(c)}
            made={madeOf(c)}
            answer={c.partId ? pieces[c.partId] : undefined}
            onAnswer={(a) =>
              setPieces((all) => {
                const next = { ...all };
                if (a) next[c.partId!] = a;
                else delete next[c.partId!];
                return next;
              })
            }
          />
        ))}
      </ul>
    </div>
    {(side || (onModel && comments.length > 0)) && (
      <aside className="flex min-h-0 flex-col rounded-lg border border-line bg-raised/50 md:max-h-[70dvh]">
        <div className="border-b border-line px-3 py-2">
          <h3 className="text-sm font-semibold text-fg">Open comments</h3>
          <p className="text-xs text-muted">Tick the ones this version fixes. They go To check, for a mentor.</p>
        </div>
        <ul className="flex-1 space-y-1 overflow-y-auto p-2">
          {comments.map((c) => (
            <li key={c.id}>
              <label className="flex cursor-pointer gap-2.5 rounded-md p-2 hover:bg-surface pointer-coarse:min-h-11">
                <input
                  type="checkbox"
                  disabled={!canCommit}
                  checked={tick.has(c.id)}
                  onChange={() =>
                    setTick((t) => {
                      const next = new Set(t);
                      if (next.has(c.id)) next.delete(c.id);
                      else next.add(c.id);
                      return next;
                    })
                  }
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                />
                <span className="min-w-0 flex-1 text-sm">
                  <span translate="no" className={`block whitespace-pre-wrap break-words ${tick.has(c.id) ? "text-muted line-through" : "text-fg"}`}>{c.body}</span>
                  <span className="mt-0.5 block text-[0.6875rem] text-subtle">
                    {c.partName && <span className="font-semibold text-fg-2">{c.partName} · </span>}
                    {c.author ?? "Someone"} · <LocalTime at={c.createdAt} />
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </aside>
    )}
    </div>
  );
}

export function ChangeBox({
  systemId,
  before,
  after,
  change: c,
  thumb,
  open,
  onToggle,
  view,
  onCommit,
  committing,
  fab,
  order,
  made = 0,
  answer,
  onAnswer,
}: {
  systemId: string;
  before: PreviewReq | null;
  after: PreviewReq | null;
  change: VersionChange;
  thumb: string | null;
  open: boolean;
  onToggle: () => void;
  view?: React.ReactNode; // beside Onshape's model: what's shown there, in place of the pictures
  onCommit?: () => void;
  committing: boolean;
  fab?: FabNow; // it is being made right now: the red band
  order?: OrderNow; // removed, or its amount changed, while it's on order
  made?: number; // nobody is making it any more, and this many were
  answer?: PiecesAnswer;
  onAnswer?: (answer: PiecesAnswer | undefined) => void;
}) {
  const chip = CHANGE_CHIP[kindOf(c)];
  const fields = Object.entries(c.fields);
  return (
    <li className={`panel overflow-hidden ${fab ? "border-2 border-red-600" : ""}`}>
      {fab && (
        <InFabWarning
          fab={fab}
          next={c.change === "removed" ? "This change takes it off the BOM: tell the shop to stop making it." : "After the commit, fab still makes the released version until it is updated there."}
        />
      )}
      {order && <OnOrderNote order={order} removed={c.change === "removed"} />}
      {made > 0 && onAnswer && (
        <div className="border-b border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-900 dark:text-red-100">
          <OldPiecesQuestion made={made} value={answer} disabled={committing} onPick={onAnswer} />
        </div>
      )}
      <button type="button" onClick={onToggle} aria-expanded={open} className="press flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-raised">
        <span className="thumb-well flex h-10 w-12 shrink-0 items-center justify-center rounded">
          {/* eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable */}
          {thumb ? <img src={thumb} alt="" className="h-full w-full object-contain" /> : <Icon name="cube" className="h-5 w-5 text-subtle" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{c.name}</span>
          {c.partNumber && <span className="block truncate font-mono text-xs text-subtle tabular-nums">{c.partNumber}</span>}
        </span>
        {c.note && <span className="hidden text-xs text-subtle sm:inline">{c.note}</span>}
        {c.collision && <CollisionBadge />}
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${chip.className}`}>{chip.label}</span>
        <Icon name="chevron" className={`h-4 w-4 text-subtle transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <div className="space-y-2 border-t border-line px-3 py-3 text-sm">
          {c.geometry && (
            <p className="text-fg">
              {c.note === "Shape not compared before" ? (view ? "No shape was stored for this part before, so it can't be compared." : "No shape was stored for this part before, so it can't be compared: check Before → After.") : "The part’s shape changed in Onshape."}
            </p>
          )}
          {c.change === "added" && <p className="text-muted">{c.note === "Back in CAD" ? "Back in the assembly; its BOM data is kept." : "New in the assembly."}</p>}
          {c.change === "removed" && <p className="text-muted">No longer in the assembly. It is hidden from the BOM; its data is kept.</p>}
          {fields.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {fields.map(([field, { from, to }]) => (
                <span key={field} title={FIELD_NAMES[field] ?? field} className="rounded-full border border-line bg-raised px-2 py-0.5 text-xs tabular-nums">
                  <span className="text-subtle line-through">{shown(field, from)}</span> <span className="text-subtle">→</span>{" "}
                  <span className="font-semibold text-fg">{shown(field, to)}</span>
                </span>
              ))}
            </div>
          )}
          {view ?? <Previews systemId={systemId} before={before} after={after} change={c} />}
          {onCommit && (
            <div className="flex justify-end">
              <button type="button" className="btn" disabled={committing} onClick={onCommit} {...costHint(CALL_COSTS.commitOnePart)}>
                Commit this part
              </button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export type PreviewReq = { side: "before" | "after"; partId?: string; draftId?: string; key?: string; rowId?: string };

// Before → After for a changed shape; one view for an added or removed part, or when only its
// properties changed.
function Previews({ systemId, before, after, change: c }: { systemId: string; before: PreviewReq | null; after: PreviewReq | null; change: VersionChange }) {
  const source = (req: PreviewReq | null) => req && { url: `/api/systems/${systemId}/preview`, body: JSON.stringify(req) };
  if (c.change === "modified" && !c.geometry) return <ChangePreviews name={c.name} before={source(before ?? after)} after={null} label="Shape unchanged" />;
  return <ChangePreviews name={c.name} before={source(before)} after={source(after)} label={before ? "Removed" : "Added"} />;
}
