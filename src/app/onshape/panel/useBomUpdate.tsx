"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { commitChanges, rebuildSystemModel } from "@/app/(app)/versions-actions";
import { buildModelAndPictures } from "@/components/viewer/buildModel";
import { afterPartsUpdate } from "@/components/versions/afterUpdate";
import { CommitWindow, type CommitProps } from "@/components/versions/CommitWindow";
import { RebuildDialog } from "@/components/versions/RebuildDialog";
import { UpdateCostWindow } from "@/components/versions/UpdateCostWindow";
import { scopedMessage, scopedTitle } from "@/lib/robotScope";
import type { PiecesAnswer } from "@/lib/versions/fabUpdate";
import { panelCheckSystem, type PanelCheck } from "./update-actions";
import { asError } from "./useModelUpdate";

// Update BOM in the Onshape panel: what it costs, the check, the Commit window's changes, the commit and the rebuild
// after it. Shown as a window over the panel (`dialog`), or as `window`'s parts beside Onshape's own model.
export function useBomUpdate(systemId: string, robotId: string, scope: string | null = null, start = false) {
  const router = useRouter();
  const [checking, startCheck] = useTransition();
  const [committing, startCommit] = useTransition();
  const [askBom, setAskBom] = useState(start); // Update BOM's cost window (Harel, 2026-12-19)
  const [found, setFound] = useState<PanelCheck | null>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [upToDate, setUpToDate] = useState(false);
  const draft = found?.draft ?? null;
  const waiting = draft?.changes.length ?? 0;

  // The 3D model and pictures after an update, with the steps on the tile.
  const rebuild = async (robotId: string, done: string) => {
    setProgress("Updating the 3D views…");
    const r = await buildModelAndPictures(robotId, systemId, setProgress).catch((err) => ({ ok: false as const, calls: 0, ...asError(err) }));
    setProgress(null);
    setNote(r.ok ? { text: scopedMessage(`${done} 3D views updated (${r.calls} Onshape calls).`, scope) } : { text: scopedMessage(`${done} The 3D views didn't update: ${r.error}`, scope), bad: true });
    router.refresh();
  };

  const checkBom = () =>
    startCheck(async () => {
      setNote(null);
      const r = await panelCheckSystem(systemId).catch(asError);
      if (r.error) return setNote({ text: scopedMessage(r.error, scope), bad: true });
      setFound(r);
      if (r.draft) {
        setCommitError(null);
        setOpen(true);
      } else {
        setNote({ text: scopedMessage("BOM is up to date with Onshape", scope) });
        setUpToDate(true);
      }
    });

  // Rebuild 3D model from the Up to date window (Harel, 2026-11-18): read the assembly again.
  const rebuildAnyway = async () => {
    const r = await rebuildSystemModel(systemId).catch(asError);
    if (r.error) return setNote({ text: scopedMessage(r.error, scope), bad: true });
    await rebuild(robotId, "Rebuilt.");
  };

  const commit = (name: string, only?: string, tick?: string[], update3d = false, pieces?: Record<string, PiecesAnswer>) =>
    startCommit(async () => {
      if (!draft) return;
      setCommitError(null);
      const r = await commitChanges(systemId, draft.id, new Date(draft.detectedAt).toISOString(), name, only, tick, update3d, pieces).catch(asError);
      if (r.error) return setCommitError(r.error);
      const rest = only ? draft.changes.filter((c) => c.key !== only) : [];
      if (!rest.length) {
        setOpen(false);
        setFound(null);
      } else setFound({ ...found, draft: { ...draft, changes: rest } });
      setNote({ text: r.message ?? scopedMessage("Committed.", scope) });
      // The part data for the export files; the 3D here, with its progress on the tile.
      afterPartsUpdate(systemId, router);
      if (r.rebuild) await rebuild(r.rebuild, r.message ?? "Committed.");
    });

  const window: (CommitProps & { id: string }) | null = draft && {
    id: draft.id + String(draft.detectedAt),
    open,
    systemId,
    draft,
    title: scope ? scopedTitle("Update BOM", scope) : undefined,
    thumbs: found?.thumbs ?? {},
    canCommit: true,
    committing,
    error: commitError,
    onCommit: commit,
    comments: found?.comments,
  };
  const before = (
    <>
      <UpdateCostWindow open={askBom} onClose={() => setAskBom(false)} onConfirm={checkBom} title={scopedTitle("Update BOM", scope)} query={`flow=bom&system=${systemId}`} />
      <RebuildDialog open={upToDate} onClose={() => setUpToDate(false)} onRebuild={() => void rebuildAnyway()} text={scopedMessage("Nothing changed in Onshape since the BOM's last version.", scope)} />
    </>
  );
  return {
    check: () => setAskBom(true),
    reopen: draft ? () => (setCommitError(null), setOpen(true)) : null,
    close: () => setOpen(false),
    busy: checking || committing || !!progress,
    status: progress ?? (checking ? "Checking Onshape for changes…" : committing ? "Committing…" : null),
    waiting: open ? 0 : waiting,
    note,
    window,
    before,
    dialog: (
      <>
        {before}
        {window && <CommitWindow {...window} key={window.id} onClose={() => setOpen(false)} />}
      </>
    ),
  };
}
