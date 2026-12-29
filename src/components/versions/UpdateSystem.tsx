"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { checkForChanges, commitChanges, rebuildSystemModel, revertToVersion } from "@/app/(app)/versions-actions";
import { useCan } from "@/components/shell/ModeContext";
import { LocalTime } from "@/components/ui/LocalTime";
import type { Draft } from "@/lib/versions/detect";
import { PARTS_UPDATING_EVENT, afterPartsUpdate } from "./afterUpdate";
import { CommitWindow, type CommitComment } from "./CommitWindow";
import { RebuildDialog } from "./RebuildDialog";
import { UpdateCostWindow } from "./UpdateCostWindow";
import { CHECK_SYSTEM_EVENT, OPEN_COMMIT_EVENT } from "./events";
import { safeAction } from "@/lib/safeAction";
import { scopedMessage, scopedTitle } from "@/lib/robotScope";
import type { PiecesAnswer } from "@/lib/versions/fabUpdate";

// Update System (plan/system-versioning.md §4, §7): checks the Manufacture assembly for
// changes and opens the Commit window when there are any. Changes found by the background
// check wait behind the "changes waiting" badge, in View mode too (read-only there). Opened from
// the Onshape panel (?check=1), it checks by itself. On phones its buttons hide and the Versions
// window's Update system runs the check (CHECK_SYSTEM_EVENT). On Robot A / Robot B the button,
// the Commit window and the messages name the robot (Harel, 2026-12-16): they share the CAD as
// Onshape branches.
export function UpdateSystem({
  systemId,
  draft: initial,
  lastSyncedAt,
  thumbs,
  latest,
  comments,
  phone = false,
  robotLabel = null,
  scope = null,
}: {
  systemId: string;
  draft: Draft | null;
  lastSyncedAt: Date | null;
  thumbs: Record<string, string | null>;
  latest: { id: string; label: string } | null; // set while a Revert holds the system behind it
  comments?: CommitComment[]; // open CAD Review comments, ticked off in the Commit window
  phone?: boolean; // CAD Review's left panel shows the buttons on phones too
  robotLabel?: string | null; // "Robot B" on Robot A / Robot B (robotKinds.ts branchRobotLabel)
  scope?: string | null; // "Robot B · Intake" (lib/robotScope.ts)
}) {
  const router = useRouter();
  const edit = useCan("sync");
  const params = useSearchParams();
  const pathname = usePathname();
  const [draft, setDraft] = useState(initial);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [checking, startCheck] = useTransition();
  const [committing, startCommit] = useTransition();
  const [loading, setLoading] = useState(false);
  const [upToDate, setUpToDate] = useState<string | null>(null); // the Up to date window's text
  const [ask, setAsk] = useState(false); // the cost window before Update System (Harel, 2026-12-19)

  useEffect(() => {
    const onUpdating = (e: Event) => setLoading((e as CustomEvent<boolean>).detail);
    window.addEventListener(PARTS_UPDATING_EVENT, onUpdating);
    return () => window.removeEventListener(PARTS_UPDATING_EVENT, onUpdating);
  }, []);

  const backToLatest = () =>
    startCommit(async () => {
      if (!latest) return;
      setMessage(null);
      setError(null);
      const r = await safeAction(() => revertToVersion(systemId, latest.id));
      if (r.error) return setError(scopedMessage(r.error, scope));
      setMessage(scopedMessage(`Back on ${latest.label}.`, scope));
      afterPartsUpdate(systemId, router);
    });

  // A newer server draft (the page's own refresh found changes) replaces the one shown.
  const [lastInitial, setLastInitial] = useState(initial);
  if (initial !== lastInitial) {
    setLastInitial(initial);
    setDraft(initial);
  }

  const check = (quick: boolean) =>
    startCheck(async () => {
      setMessage(null);
      setError(null);
      const r = await safeAction(() => checkForChanges(systemId, quick));
      if (r.error) return setError(scopedMessage(r.error, scope));
      setDraft(r.draft ?? null);
      if (r.applied) afterPartsUpdate(systemId, router);
      if (r.draft) {
        setCommitError(null);
        setOpen(true);
      } else if (!quick) {
        setMessage(scopedMessage(`Up to date with Onshape (${r.calls} Onshape calls).`, scope));
        setUpToDate(scopedMessage(`Nothing changed in Onshape since the BOM's last version (${r.calls} Onshape calls).`, scope));
      }
    });

  // Rebuild 3D model from the Up to date window: the system's assembly is read again, then the
  // page's viewer (or this) rebuilds the model and pictures.
  const rebuild = () =>
    startCheck(async () => {
      setMessage(null);
      setError(null);
      const r = await safeAction(() => rebuildSystemModel(systemId));
      if (r.error || !r.robotId) return setError(scopedMessage(r.error ?? "The rebuild failed.", scope));
      afterPartsUpdate(systemId, router, { rebuild: r.robotId });
    });

  // An Outdated tag's missed update opens this window.
  useEffect(() => {
    const onOpen = () => {
      setCommitError(null);
      setOpen(true);
    };
    window.addEventListener(OPEN_COMMIT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_COMMIT_EVENT, onOpen);
  }, []);

  // The Versions window's Update system (phones) opens the same cost window.
  useEffect(() => {
    const onCheck = () => setAsk(true);
    window.addEventListener(CHECK_SYSTEM_EVENT, onCheck);
    return () => window.removeEventListener(CHECK_SYSTEM_EVENT, onCheck);
  }, []);

  const autoChecked = useRef(false);
  useEffect(() => {
    if (params.get("check") !== "1" || autoChecked.current) return;
    autoChecked.current = true;
    router.replace(pathname, { scroll: false });
    check(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when opened from the Onshape panel
  }, [params]);

  const commit = (name: string, only?: string, tick?: string[], update3d = false, pieces?: Record<string, PiecesAnswer>) =>
    startCommit(async () => {
      if (!draft) return;
      setCommitError(null);
      const r = await safeAction(() => commitChanges(systemId, draft.id, new Date(draft.detectedAt).toISOString(), name, only, tick, update3d, pieces));
      if (r.error) return setCommitError(r.error);
      const rest = only ? draft.changes.filter((c) => c.key !== only) : [];
      if (!rest.length) {
        setOpen(false);
        setDraft(null);
      } else setDraft({ ...draft, changes: rest });
      setMessage(r.message ?? null);
      afterPartsUpdate(systemId, router, { rebuild: r.rebuild });
    });

  const waiting = draft?.changes.length ?? 0;
  if (!edit && !draft && !loading) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {edit && latest && (
        <button
          className={`btn-primary ${phone ? "" : "max-sm:hidden"}`}
          disabled={committing}
          title="Put every part back on the latest version. Reverting to an older version is in Versions."
          onClick={backToLatest}
        >
          {committing ? "Updating…" : scopedTitle(`Back to latest (${latest.label})`, robotLabel)}
        </button>
      )}
      {edit && !latest && (
        <button
          className={`btn ${phone ? "" : "max-sm:hidden"}`}
          disabled={checking || committing}
          title="Check the Onshape assembly for changed, added and removed parts. Nothing reaches the BOM until you commit."
          onClick={() => setAsk(true)}
          {...costHint(CALL_COSTS.checkBom)}
        >
          {checking ? "Checking Onshape…" : scopedTitle("Update System", robotLabel)}
        </button>
      )}
      {draft && (
        <button
          type="button"
          onClick={() => {
            setCommitError(null);
            setOpen(true);
          }}
          className="press inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-sm font-semibold text-amber-600 hover:border-amber-500/70"
        >
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          <span className="font-mono tabular-nums">{waiting}</span> {waiting === 1 ? "change waiting in Onshape" : "changes waiting in Onshape"}
        </button>
      )}
      {checking && <span className="animate-pulse text-sm text-subtle sm:hidden">Checking Onshape…</span>}
      {message && <span className="text-sm text-emerald-600">{message}</span>}
      {loading && <span className="animate-pulse text-sm text-subtle">Loading the new part data and 3D views…</span>}
      {error && <span className="text-sm text-rose-600">{error}</span>}
      {!message && !error && !draft && lastSyncedAt && (
        <span className="text-xs text-subtle max-sm:hidden">Last committed <LocalTime at={lastSyncedAt.toISOString()} /></span>
      )}
      <UpdateCostWindow open={ask} onClose={() => setAsk(false)} onConfirm={() => check(false)} title={scopedTitle("Update System", scope)} query={`flow=bom&system=${systemId}`} />
      <RebuildDialog open={!!upToDate} onClose={() => setUpToDate(null)} onRebuild={rebuild} text={upToDate ?? ""} />
      {draft && (
        <CommitWindow
          key={draft.id + String(draft.detectedAt)}
          open={open}
          onClose={() => setOpen(false)}
          systemId={systemId}
          draft={draft}
          title={scope ? scopedTitle("Update BOM", scope) : undefined}
          thumbs={thumbs}
          canCommit={edit}
          committing={committing}
          error={commitError}
          onCommit={commit}
          comments={comments}
        />
      )}
    </div>
  );
}
