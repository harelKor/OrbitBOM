"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CALL_COSTS, costHint } from "@/config/callCosts";
import { CadCommitBody } from "@/components/versions/CadCommitWindow";
import { useCommitChecks } from "@/components/versions/CommitWarnings";
import { CommitBody } from "@/components/versions/CommitWindow";
import { scopedTitle } from "@/lib/robotScope";
import { modelKeyOf, type Change } from "@/lib/panel/changesDrawn";
import { UpdateBasepartTile } from "../BasepartTile";
import { useBridge, type Bridge } from "../live/useBridge";
import { tileClass, TileBody } from "../tiles";
import { UpdateSystemTile } from "../UpdateTile";
import { useBomUpdate } from "../useBomUpdate";
import { useModelUpdate } from "../useModelUpdate";
import { useChangesOnModel } from "./useChangesOnModel";
import { useBomScene, useCadScene } from "./useScene";

type Props = { query: string; eid: string; robotId: string; systemId: string | null; basepart: boolean; name: string; robotName: string; robotLabel: string | null; scope: string | null; go: "bom" | "cad" | "basepart" | null };
type Update = ReturnType<typeof useModelUpdate>;
type BomUpdate = ReturnType<typeof useBomUpdate>;

// What an update changes, on Onshape's own model, with the list beside it. The checks, the cost window, the questions
// and the commit are the panel home's own (useBomUpdate, useModelUpdate); only the showing is different.
export function ChangesPage(p: Props) {
  const b = useBridge();
  // The extension says hello a moment after the page loads.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 800);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="space-y-4 p-4 text-sm">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted" translate="no">{p.robotName}</p>
          <h1 className="truncate text-lg font-semibold">
            {p.robotLabel && <span className="mr-1.5 inline-block rounded-md bg-accent px-1.5 py-0.5 align-[0.1em] text-sm text-white">{p.robotLabel}</span>}
            <span translate="no">{p.name}</span>
            {p.basepart && " · Basepart"}
          </h1>
        </div>
        <Link href={`/onshape/panel?${p.query}`} className="btn h-9 shrink-0 px-3 text-xs active:scale-[0.98]">
          ← Back
        </Link>
      </div>
      {b.bridge >= 2 ? (
        p.basepart ? <Basepart {...p} b={b} /> : <Final {...p} b={b} systemId={p.systemId!} />
      ) : waited ? (
        <>
          <p className="text-xs text-muted">To see the changes on the model you need the new OrbitParts extension.</p>
          {p.basepart ? <UpdateBasepartTile robotId={p.robotId} systemId={p.systemId} robotLabel={p.robotLabel} scope={p.scope} /> : <UpdateSystemTile systemId={p.systemId!} robotId={p.robotId} robotLabel={p.robotLabel} scope={p.scope} />}
        </>
      ) : null}
    </div>
  );
}

function Final({ b, eid, robotId, systemId, robotLabel, scope, go }: Props & { b: Bridge; systemId: string }) {
  const bom = useBomUpdate(systemId, robotId, scope, go === "bom");
  const cad = useModelUpdate("final", { systemId }, robotId, scope, go === "cad");
  const busy = bom.busy || cad.busy;
  return (
    <>
      {bom.before}
      {cad.before}
      {bom.window?.open ? (
        <BomChanges key={bom.window.id} b={b} eid={eid} robotId={robotId} systemId={systemId} u={bom} />
      ) : cad.window?.open ? (
        <CadChanges key={cad.window.id} b={b} eid={eid} u={cad} />
      ) : (
        <div className="grid gap-3">
          <UpdateButton u={bom} busy={busy} icon="☰" title={scopedTitle("Update BOM", robotLabel)} sub="Check Onshape and commit the BOM's next version" tone="accent" cost={CALL_COSTS.checkBom} waiting={bom.waiting} />
          <UpdateButton u={cad} busy={busy} icon="◈" title={scopedTitle("Update CAD", robotLabel)} sub="See what changed, then move the 3D views and the CAD version tree to now" tone="violet" cost={CALL_COSTS.checkCad} waiting={cad.window?.changes.length ?? 0} />
        </div>
      )}
    </>
  );
}

function Basepart({ b, eid, robotId, systemId, robotLabel, scope, go }: Props & { b: Bridge }) {
  const u = useModelUpdate("basepart", systemId ? { systemId } : { robotId }, robotId, scope, go === "basepart");
  return (
    <>
      {u.before}
      {u.window?.open ? (
        <CadChanges key={u.window.id} b={b} eid={eid} u={u} />
      ) : (
        <UpdateButton u={u} busy={u.busy} icon="⟳" title={scopedTitle("Update Basepart", robotLabel)} sub="See what changed, then update the Basepart's 3D and version tree" tone="accent" cost={CALL_COSTS.checkCad} waiting={u.window?.changes.length ?? 0} />
      )}
    </>
  );
}

function UpdateButton({ u, busy, icon, title, sub, tone, cost, waiting }: { u: Update | BomUpdate; busy: boolean; icon: string; title: string; sub: string; tone: "accent" | "violet"; cost: (typeof CALL_COSTS)[keyof typeof CALL_COSTS]; waiting: number }) {
  return (
    <div>
      <button type="button" disabled={busy} aria-busy={u.busy} onClick={() => (u.reopen ? u.reopen() : u.check())} className={tileClass(tone)} {...(u.reopen ? {} : costHint(cost))}>
        <TileBody icon={u.busy ? "" : icon} title={title} sub={u.status ?? (u.reopen ? (waiting ? `${waiting} ${waiting === 1 ? "change" : "changes"} waiting: tap to see them` : "Checked: tap to commit") : sub)} />
        {u.busy && <span className={`absolute top-1/2 left-9 h-8 w-8 -translate-y-1/2 animate-spin rounded-full border-4 ${tone === "accent" ? "border-white/30 border-t-white" : "border-violet-500/30 border-t-violet-500"}`} aria-hidden />}
      </button>
      {u.note && !u.busy && <p className={`mt-1.5 px-1 text-xs ${u.note.bad ? "text-bad" : "text-fg-2"}`}>{u.note.text}</p>}
    </div>
  );
}

function Head({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <h2 className="min-w-0 flex-1 text-base font-semibold">{title}</h2>
      <button type="button" onClick={onClose} className="btn h-8 px-2.5 text-xs active:scale-[0.98]" title="Nothing is lost: the changes wait until you commit">
        Not now
      </button>
    </div>
  );
}

// The colours and the camera's way back, kept in sight while the list is read.
const Legend = ({ children }: { children: React.ReactNode }) => <div className="sticky top-0 z-10 -mx-4 border-b border-line bg-surface px-4 py-1.5">{children}</div>;

function CadChanges({ b, eid, u }: { b: Bridge; eid: string; u: Update }) {
  const w = u.window!;
  const changes = useMemo<Change[]>(() => w.changes.map((c) => ({ id: c.key, key: c.key, name: c.name, change: c.change, geometry: c.geometry })), [w.changes]);
  const checks = useCommitChecks(w.robotId, w.check, w.changes, !!w.together, true);
  const { scene, error } = useCadScene(checks && "models" in checks ? checks.models : undefined, changes);
  const { model, legend } = useChangesOnModel(b, eid, scene, changes, !!w.together);
  const bad = error ?? (checks?.state === "error" ? checks.error : null);
  return (
    <div className="space-y-3">
      <Head title={w.title ?? `Update ${w.what}`} onClose={u.close} />
      {changes.length > 0 && <Legend>{bad ? <p className="text-xs text-bad">{`The changes can't be shown on the model: ${bad}`}</p> : scene ? legend : <p className="text-xs text-muted">Reading the 3D…</p>}</Legend>}
      <CadCommitBody {...w} checks={checks} onModel={model} />
    </div>
  );
}

function BomChanges({ b, eid, robotId, systemId, u }: { b: Bridge; eid: string; robotId: string; systemId: string; u: BomUpdate }) {
  const w = u.window!;
  const changes = useMemo<Change[]>(() => w.draft.changes.map((c) => ({ id: c.key, key: modelKeyOf(c.key), name: c.name, change: c.change, geometry: c.geometry })), [w.draft]);
  const { scene, error } = useBomScene(b, eid, robotId, systemId, w.draft);
  const { model, legend } = useChangesOnModel(b, eid, scene, changes, false);
  return (
    <div className="space-y-3">
      <Head title={w.title ?? "Update BOM"} onClose={u.close} />
      <Legend>{error ? <p className="text-xs text-bad">{`The changes can't be shown on the model: ${error}`}</p> : scene ? legend : <p className="text-xs text-muted">Reading the 3D…</p>}</Legend>
      <CommitBody {...w} onModel={model} />
    </div>
  );
}
