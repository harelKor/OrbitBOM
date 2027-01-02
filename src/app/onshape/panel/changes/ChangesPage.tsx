"use client";

import { useMemo } from "react";
import { CadCommitBody } from "@/components/versions/CadCommitWindow";
import { useCommitChecks } from "@/components/versions/CommitWarnings";
import { CommitBody } from "@/components/versions/CommitWindow";
import { modelKeyOf, type Change } from "@/lib/panel/changesDrawn";
import { Head } from "../Head";
import { useBridge, type Bridge } from "../live/useBridge";
import { NeedsExtension } from "../NeedsExtension";
import { UpdateButton } from "../UpdateButton";
import { BASE, BOM, CAD, UpdateBasepart, UpdateSystem } from "../UpdateTile";
import { useBomUpdate } from "../useBomUpdate";
import { useModelUpdate } from "../useModelUpdate";
import { useChangesOnModel } from "./useChangesOnModel";
import { useBomScene, useCadScene } from "./useScene";

type Props = { query: string; eid: string; robotId: string; systemId: string | null; basepart: boolean; name: string; robotName: string; robotLabel: string | null; scope: string | null; go: "bom" | "cad" | "basepart" | null; me: string };
type Update = ReturnType<typeof useModelUpdate>;
type BomUpdate = ReturnType<typeof useBomUpdate>;

// What an update changes, on Onshape's own model, with the list beside it. The checks, the cost window, the questions
// and the commit are the panel home's own (useBomUpdate, useModelUpdate); only the showing is different.
export function ChangesPage(p: Props) {
  const b = useBridge();
  if (b.bridge >= 2) return p.basepart ? <Basepart {...p} b={b} /> : <Final {...p} b={b} systemId={p.systemId!} />;
  return (
    <div className="text-sm">
      <PageHead {...p} />
      <div className="space-y-3 p-3">
        <div className="text-xs text-muted">
          <NeedsExtension />
        </div>
        {p.basepart ? <UpdateBasepart robotId={p.robotId} systemId={p.systemId} scope={p.scope} onModel={false} /> : <UpdateSystem systemId={p.systemId!} robotId={p.robotId} scope={p.scope} onModel={false} />}
      </div>
    </div>
  );
}

const nameOf = (p: Omit<Props, "systemId">) => (p.basepart ? `Basepart · ${p.name}` : p.name);
const PageHead = ({ busy, ...p }: Props & { busy?: boolean }) => <Head title={p.basepart ? "Update Basepart" : "Update"} query={p.query} robot={p.robotLabel} name={nameOf(p)} busy={busy} />;

function Final({ b, systemId, ...p }: Props & { b: Bridge; systemId: string }) {
  const { eid, robotId, scope, go } = p;
  const bom = useBomUpdate(systemId, robotId, scope, go === "bom");
  const cad = useModelUpdate("final", { systemId }, robotId, scope, go === "cad");
  const busy = bom.busy || cad.busy;
  return (
    <div className="text-sm">
      {bom.before}
      {cad.before}
      {bom.window?.open ? (
        <BomChanges key={bom.window.id} b={b} eid={eid} robotId={robotId} systemId={systemId} u={bom} at={p} me={p.me} />
      ) : cad.window?.open ? (
        <CadChanges key={cad.window.id} b={b} eid={eid} u={cad} at={p} me={p.me} />
      ) : (
        <>
          <PageHead {...p} systemId={systemId} busy={busy} />
          <div className="space-y-2 p-3">
            <UpdateButton {...BOM} u={bom} disabled={busy} main waiting={bom.waiting} />
            <UpdateButton {...CAD} u={cad} disabled={busy} waiting={cad.window?.changes.length} />
          </div>
        </>
      )}
    </div>
  );
}

function Basepart({ b, ...p }: Props & { b: Bridge }) {
  const { eid, robotId, systemId, scope, go } = p;
  const u = useModelUpdate("basepart", systemId ? { systemId } : { robotId }, robotId, scope, go === "basepart");
  return (
    <div className="text-sm">
      {u.before}
      {u.window?.open ? (
        <CadChanges key={u.window.id} b={b} eid={eid} u={u} at={p} me={p.me} />
      ) : (
        <>
          <PageHead {...p} busy={u.busy} />
          <div className="p-3">
            <UpdateButton {...BASE} u={u} disabled={u.busy} main waiting={u.window?.changes.length} />
          </div>
        </>
      )}
    </div>
  );
}

// An open update's head: back keeps the changes, which wait until they're committed.
type At = Omit<Props, "systemId">;
const OpenHead = ({ title, at, u }: { title: string; at: At; u: Update | BomUpdate }) => <Head title={title} robot={at.robotLabel} name={at.name} onBack={u.close} busy={u.busy} />;

// Update BOM's colours and the camera's way back, kept in sight while the list is read.
const Legend = ({ children }: { children: React.ReactNode }) => <div className="sticky top-12 z-10 border-b border-line bg-surface px-3 py-1.5">{children}</div>;

function CadChanges({ b, eid, u, at, me }: { b: Bridge; eid: string; u: Update; at: At; me: string }) {
  const w = u.window!;
  const changes = useMemo<Change[]>(() => w.changes.map((c) => ({ id: c.key, key: c.key, name: c.name, change: c.change, geometry: c.geometry })), [w.changes]);
  const checks = useCommitChecks(w.robotId, w.check, w.changes, !!w.together, true);
  const { scene, error } = useCadScene(checks && "models" in checks ? checks.models : undefined, changes);
  const { model } = useChangesOnModel(b, eid, scene, changes, !!w.together);
  const bad = error ?? (checks?.state === "error" ? checks.error : null);
  return (
    <>
      <OpenHead title={`Update ${w.what}`} at={at} u={u} />
      <div className="p-3">
      <CadCommitBody
        {...w}
        checks={checks}
        onModel={{
          ...model,
          me,
          head: scene || bad ? model.head : <span className="text-xs text-muted">Reading the 3D…</span>,
          note: bad ? <p className="text-xs text-bad">{`The changes can't be shown on the model: ${bad}`}</p> : model.note,
        }}
      />
      </div>
    </>
  );
}

function BomChanges({ b, eid, robotId, systemId, u, at, me }: { b: Bridge; eid: string; robotId: string; systemId: string; u: BomUpdate; at: At; me: string }) {
  const w = u.window!;
  const changes = useMemo<Change[]>(() => w.draft.changes.map((c) => ({ id: c.key, key: modelKeyOf(c.key), name: c.name, change: c.change, geometry: c.geometry })), [w.draft]);
  const { scene, error } = useBomScene(b, eid, robotId, systemId, w.draft);
  const { model, legend } = useChangesOnModel(b, eid, scene, changes, false);
  return (
    <>
      <OpenHead title="Update BOM" at={at} u={u} />
      <Legend>{error ? <p className="text-xs text-bad">{`The changes can't be shown on the model: ${error}`}</p> : scene ? legend : <p className="text-xs text-muted">Reading the 3D…</p>}</Legend>
      <div className="p-3">
        <CommitBody {...w} onModel={{ ...model, me }} />
      </div>
    </>
  );
}
