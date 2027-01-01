"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { checkCad, commitCad, type CadOwner } from "@/app/(app)/versions-actions";
import { buildModel, buildModelAndPictures } from "@/components/viewer/buildModel";
import { CadCommitWindow, type CadCommitProps } from "@/components/versions/CadCommitWindow";
import { UpdateCostWindow } from "@/components/versions/UpdateCostWindow";
import type { ModelKind } from "@/db/schema";
import type { CadChange } from "@/lib/versions/cadDiff";
import type { Together } from "@/lib/versions/moves";
import { scopedMessage, scopedTitle } from "@/lib/robotScope";

// Update CAD and Update Basepart in the Onshape panel (Harel, 2026-11-13): check Onshape (the tile
// shows Loading…), open the Commit window with what changed, commit, then rebuild that 3D model
// from here (and, for the Final, the pictures). `busy` and `status` drive the tile. `scope`
// ("Robot B · Intake", Robot A / Robot B only) goes on the Commit window's title and the notes
// (Harel, 2026-12-16).
export function useModelUpdate(kind: ModelKind, owner: CadOwner, robotId: string, scope: string | null = null, start = false) {
  const router = useRouter();
  const [checking, startCheck] = useTransition();
  const [committing, startCommit] = useTransition();
  const [found, setFound] = useState<{ draftId: string; changes: CadChange[]; together?: Together; oneName?: string[] } | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [ask, setAsk] = useState(start); // the cost window first (Harel, 2026-12-19)
  const what = kind === "basepart" ? "Basepart" : "CAD";
  const costQuery = `flow=${kind === "basepart" ? "basepart" : "cad"}&${"systemId" in owner ? `system=${owner.systemId}` : `robot=${owner.robotId}`}`;

  const run = () =>
    startCheck(async () => {
      setNote(null);
      setError(null);
      const r = await checkCad(kind, owner).catch(asError);
      if (r.rebuildOnly) {
        setProgress("Updating the 3D view…");
        const b = await buildModel(r.rebuildOnly, setProgress, kind).catch((err) => ({ ok: false as const, calls: 0, ...asError(err) }));
        setProgress(null);
        return setNote(b.ok ? { text: scopedMessage(`3D view updated (${b.calls} Onshape calls).`, scope) } : { text: scopedMessage(b.error, scope), bad: true });
      }
      if (r.error || !r.draftId) return setNote({ text: scopedMessage(r.error ?? "The check failed.", scope), bad: true });
      setFound({ draftId: r.draftId, changes: r.changes ?? [], together: r.together, oneName: r.oneName });
      setOpen(true);
    });

  const commit = (makeVersion: boolean, name: string) =>
    startCommit(async () => {
      if (!found) return;
      setError(null);
      const r = await commitCad(kind, owner, found.draftId, makeVersion, name).catch(asError);
      if (r.error) return setError(r.error);
      setOpen(false);
      setFound(null);
      const done = r.message ?? scopedMessage(`${what} updated.`, scope);
      setNote({ text: done });
      setProgress("Updating the 3D views…");
      const b = await (kind === "basepart" ? buildModel(robotId, setProgress, "basepart") : buildModelAndPictures(robotId, "systemId" in owner ? owner.systemId : undefined, setProgress)).catch((err) => ({ ok: false as const, calls: 0, ...asError(err) }));
      setProgress(null);
      setNote(b.ok ? { text: `${done} 3D views updated (${(r.calls ?? 0) + b.calls} Onshape calls).` } : { text: `${done} The 3D views didn't update: ${b.error}`, bad: true });
      router.refresh();
    });

  const before = <UpdateCostWindow open={ask} onClose={() => setAsk(false)} onConfirm={run} title={scopedTitle(`Update ${what}`, scope)} query={costQuery} />;
  const window: (CadCommitProps & { id: string }) | null = found && {
    id: found.draftId,
    open,
    robotId,
    what,
    title: scope ? scopedTitle(`Update ${what}`, scope) : undefined,
    changes: found.changes,
    together: found.together,
    oneName: found.oneName,
    committing,
    error,
    onCommit: commit,
    check: { kind, owner: "systemId" in owner ? owner.systemId : "robot", draftId: found.draftId },
  };
  return {
    check: () => setAsk(true),
    reopen: found ? () => setOpen(true) : null,
    busy: checking || committing || !!progress,
    status: progress ?? (checking ? "Checking Onshape for changes…" : committing ? "Committing…" : null),
    note,
    window, // what the Commit window shows, for the page beside Onshape's own model (changes/)
    before, // the cost window
    close: () => setOpen(false),
    dialog: (
      <>
        {before}
        {window && <CadCommitWindow {...window} key={window.id} onClose={() => setOpen(false)} />}
      </>
    ),
  };
}

// A server action or build that threw (Onshape or the site unreachable, a lost connection): the
// tile says so instead of the panel falling to the error page.
export function asError(err: unknown): { error: string } & Partial<Record<"rebuildOnly" | "draftId" | "draft" | "changes" | "together" | "message" | "calls" | "rebuild", undefined>> {
  console.error(err);
  return { error: "The update didn't get an answer. Check the connection and try again." };
}
