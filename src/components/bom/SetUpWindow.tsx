"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { okSetup } from "@/app/(app)/robots/[robotId]/review/actions";
import { BULK_TOGGLE_EVENT, setNamingDock, type BulkToggleDetail } from "@/components/dashboard/modelEvents";
import { useMaterials } from "@/components/shell/MaterialColors";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { usePhone } from "@/components/ui/usePhone";
import { COTS_PROCESS, machineName } from "@/config/machines";
import { alikeRows, isComplete, type AlikeKind, type AlikeRow, type SetupFact, type SetupValues } from "@/lib/parts/alike";
import type { PartChanges } from "@/lib/parts/changes";
import { read } from "@/lib/reads";
import { safeAction } from "@/lib/safeAction";
import { Collage } from "./GroupCards";
import { findMaterial, freeMaterial, machineOptions, materialOptions, materialValue, pickMaterial, TYPE_OPTIONS } from "./options";
import { openPartWindow } from "./PartDetailsHost";
import { OptionList, Popover, type Option } from "./Popover";
import { partPicture, partTitle, type CardPart } from "./types";

const KIND: Record<AlikeKind, string> = {
  hex: "Hex shafts",
  "box-tube": "Box tubes",
  "round-tube": "Round tubes",
  rod: "Round bars",
  spacer: "Spacers",
  plate: "Plates",
  block: "Other shapes",
  bought: "Bought parts",
  unknown: "Not in the 3D model yet",
};
const TYPE_NAME: Record<SetupValues["classification"], string> = { inhouse: "In-House", cots: "COTS", external: "In-House", undefined: "Undefined" };

// Set up (Harel, 2026-12-31): the system's parts still to set up, alike ones as one row with the app's
// suggestion filled in, so one OK answers for all of them. A row opens to show its parts; one taken out
// gets a row of its own. On a PC the page's 3D view docks on the left (as in Naming) with the pressed
// row's parts lit; a tap on a part there finds its row. Nothing is set before an OK.
export function SetUpWindow({ parts, onLight, onClose }: { parts: CardPart[]; onLight: (ids: string[]) => void; onClose: () => void }) {
  const phone = usePhone();
  // The facts, read again for parts that changed meanwhile (edited in their window, a new suggestion).
  const [facts, setFacts] = useState<Record<string, SetupFact> | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const sig = parts.map((p) => `${p.id}:${new Date(p.lastModifiedAt).getTime()}:${p.review ? 1 : 0}`).join();
  const seen = useRef(new Map<string, string>());
  useEffect(() => {
    const want = sig.split(",").filter(Boolean).flatMap((s) => {
      const id = s.slice(0, s.indexOf(":"));
      return seen.current.get(id) === s ? [] : [{ id, s }];
    });
    if (!want.length) return;
    let live = true;
    read("setupFactsOf", want.map((w) => w.id).join()).then(
      (f) => {
        if (!live) return;
        want.forEach((w) => seen.current.set(w.id, w.s));
        setFailed(false);
        setFacts((all) => ({ ...all, ...f }));
      },
      () => live && setFailed(true),
    );
    return () => void (live = false);
  }, [sig, attempt]);

  const [apart, setApart] = useState<ReadonlySet<string>>(() => new Set());
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set()); // OK'd, until the page's data says so
  const open = useMemo(() => parts.filter((p) => !done.has(p.id)), [parts, done]);
  const rows = useMemo(() => (facts || !parts.length ? alikeRows(open, facts ?? {}, partTitle, apart) : []), [open, parts.length, facts, apart]);
  // What the member changed on a row before its OK.
  const [edits, setEdits] = useState<Record<string, SetupValues>>({});
  const [lit, setLit] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState<string | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());

  // The pressed row's parts, in the page's 3D view.
  const litRow = rows.find((r) => r.key === lit);
  const litIds = useMemo(() => litRow?.parts.map((p) => p.id) ?? [], [litRow]);
  useEffect(() => onLight(litIds), [onLight, litIds]);
  const rowsRef = useRef(rows);
  useEffect(() => void (rowsRef.current = rows));
  useEffect(() => {
    const onTap = (e: Event) => {
      const { partId } = (e as CustomEvent<BulkToggleDetail>).detail;
      const row = partId && rowsRef.current.find((r) => r.parts.some((p) => p.id === partId || p.memberIds?.includes(partId)));
      if (!row) return setLit(null);
      setLit(row.key);
      document.getElementById(`setup-${row.key}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    window.addEventListener(BULK_TOGGLE_EVENT, onTap);
    return () => window.removeEventListener(BULK_TOGGLE_EVENT, onTap);
  }, []);

  // The page's own 3D view over the left pane (modelEvents NAMING_DOCK_EVENT).
  const slot = useRef<HTMLDivElement>(null);
  const [hasViewer, setHasViewer] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a page check, once
  useEffect(() => setHasViewer(!!document.getElementById("viewer")), []);
  const docked = hasViewer && !phone;
  useEffect(() => {
    const el = slot.current;
    if (!docked || !el) return;
    const send = () => {
      const r = el.getBoundingClientRect();
      setNamingDock({ rect: { left: r.left, top: r.top, width: r.width, height: r.height }, colors: {}, plain: true });
    };
    send();
    const watch = new ResizeObserver(send);
    watch.observe(el);
    window.addEventListener("resize", send);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", send);
      setNamingDock(null);
    };
  }, [docked]);

  const ok = async (row: AlikeRow<CardPart>, values: SetupValues) => {
    const ids = row.parts.map((p) => p.id);
    setBusy((b) => new Set([...b, row.key]));
    const r = await safeAction(() => okSetup(ids, toChanges(values)));
    setBusy((b) => new Set([...b].filter((k) => k !== row.key)));
    if (r.error) return toast(r.error, true);
    setDone((d) => new Set([...d, ...ids]));
    if (r.message) toast(r.message);
  };

  const left = open.length;
  return (
    <>
      <div aria-hidden className="fixed inset-0 z-[45] bg-black/55" />
      <aside role="dialog" aria-modal="true" aria-label="Set up" className={`fixed z-[45] flex flex-col overflow-hidden bg-surface shadow-2xl ${phone ? "inset-0" : "inset-3 rounded-xl border border-line-strong lg:inset-5"}`}>
        <header className="flex items-center gap-3 border-b border-line px-4 py-2.5">
          <h2 className="text-lg font-semibold">Set up</h2>
          {facts && left > 0 && (
            <span className="min-w-0 flex-1 truncate text-sm text-muted tabular-nums">
              {left === 1 ? "1 part" : rows.length === 1 ? `${left} parts in 1 row` : `${left} parts in ${rows.length} rows`}
            </span>
          )}
          <button type="button" onClick={onClose} aria-label="Close" className="press ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-fg active:scale-[0.98]">
            <Icon name="close" className="h-4 w-4" />
          </button>
        </header>
        <div className="flex min-h-0 flex-1">
          {docked && <div ref={slot} aria-hidden className="h-full w-[45%] shrink-0 border-r border-line bg-raised/40" />}
          <div className="min-w-0 flex-1 overflow-y-auto p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {!left ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <CheckIcon className="h-10 w-10 text-ok" />
                <p className="text-lg font-semibold">Every part is set up</p>
                <button type="button" className="btn-primary active:scale-[0.98]" onClick={onClose}>
                  Done
                </button>
              </div>
            ) : failed && !facts ? (
              <p className="py-8 text-center text-sm text-muted">
                Couldn&apos;t load the parts.{" "}
                <button type="button" className="font-medium text-accent" onClick={() => setAttempt((n) => n + 1)}>
                  Try again
                </button>
              </p>
            ) : !facts ? (
              <p className="py-8 text-center text-sm text-muted">Reading the parts…</p>
            ) : (
              <ul className="space-y-2">
                {rows.map((row) => (
                  <Row
                    key={row.key}
                    row={row}
                    values={edits[row.key] ?? row.values}
                    changed={row.key in edits}
                    lit={lit === row.key}
                    unfolded={unfolded === row.key}
                    busy={busy.has(row.key)}
                    onLit={() => setLit(row.key)}
                    onUnfold={() => setUnfolded((k) => (k === row.key ? null : row.key))}
                    onEdit={(v) => setEdits((all) => ({ ...all, [row.key]: v }))}
                    onApart={(id) => setApart((s) => new Set([...s, id]))}
                    onOk={(v) => void ok(row, v)}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}

// What an OK saves. A bought part's material and machines aren't its own to set.
function toChanges(v: SetupValues): PartChanges {
  if (v.classification === "cots") return { classification: "cots", inventoryItemId: v.inventoryItemId };
  return { classification: v.classification, material: v.material, inventoryItemId: v.inventoryItemId, process1: v.process1, addedProcesses: v.addedProcesses };
}

const FIELD = "max-w-full rounded-lg border border-line-strong bg-raised/50 px-2 py-1 text-sm font-medium pointer-coarse:min-h-9";
const MISSING = "max-w-full rounded-lg border border-amber-500/60 bg-amber-500/10 px-2 py-1 text-sm font-medium text-warn pointer-coarse:min-h-9";

function Row({
  row,
  values: v,
  changed,
  lit,
  unfolded,
  busy,
  onLit,
  onUnfold,
  onEdit,
  onApart,
  onOk,
}: {
  row: AlikeRow<CardPart>;
  values: SetupValues;
  changed: boolean;
  lit: boolean;
  unfolded: boolean;
  busy: boolean;
  onLit: () => void;
  onUnfold: () => void;
  onEdit: (v: SetupValues) => void;
  onApart: (id: string) => void;
  onOk: (v: SetupValues) => void;
}) {
  const materials = useMaterials();
  const n = row.parts.length;
  const pieces = row.parts.reduce((sum, p) => sum + p.quantity, 0);
  const cots = v.classification === "cots";
  const undef = v.classification === "undefined";
  const complete = isComplete(v);
  const item = findMaterial(materials, v.inventoryItemId)?.name ?? row.parts.find((p) => p.shelfSuggestion?.itemId === v.inventoryItemId)?.shelfSuggestion?.itemName;
  const material = cots ? (v.inventoryItemId ? (item ?? "Inventory item") : null) : (v.material ?? item ?? null);
  // One part, or bought ones that are all the same thing, go by name.
  const name = n === 1 || row.kind === "bought" ? partTitle(row.parts[0]) : null;
  const pics = row.parts.map((p) => ({ thumbUrl: partPicture(p) }));
  return (
    <li id={`setup-${row.key}`} className={`rounded-xl border p-2.5 ${lit ? "border-accent bg-accent/5" : "border-line"} ${busy ? "pointer-events-none opacity-60" : ""}`} onPointerDown={onLit}>
      <div className="flex items-start gap-3">
        <button type="button" onClick={onUnfold} aria-expanded={unfolded} className="press flex min-w-0 flex-1 items-center gap-3 text-left active:scale-[0.99]">
          <Collage parts={pics} />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-2 font-semibold text-fg">
              {name ? (
                <span translate="no" dir="auto" className="min-w-0 truncate">{name}</span>
              ) : (
                <>
                  <span>{KIND[row.kind]}</span>
                  {row.size && <span translate="no" dir="ltr" className="tabular-nums">{row.size} mm</span>}
                </>
              )}
            </span>
            <span className="mt-0.5 flex items-center gap-1 text-xs text-subtle tabular-nums">
              <span>{`${n === 1 ? "1 part" : `${n} parts`}, ${pieces === 1 ? "1 piece" : `${pieces} pieces`}`}</span>
              <Icon name="chevron" className={`h-3.5 w-3.5 transition-transform ${unfolded ? "rotate-90" : ""}`} />
            </span>
          </span>
        </button>
        <button type="button" className={`${complete ? "btn-primary" : "btn"} shrink-0 gap-1.5 active:scale-[0.98]`} disabled={!complete || busy} title={complete ? "Set these parts up like this" : cots ? "Pick its shelf item first" : "Pick a type, a machine and a material first"} onClick={() => onOk(v)}>
          <CheckIcon className="h-4 w-4" />
          {busy ? "Saving…" : "OK"}
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Pick className={undef ? MISSING : FIELD} shown={TYPE_NAME[v.classification]} options={TYPE_OPTIONS} value={v.classification} onPick={(c) => c && onEdit({ ...v, classification: c as SetupValues["classification"], ...((c === "cots") !== cots && { inventoryItemId: null, material: null }) })} />
        {!undef && (
          <Pick
            className={material ? FIELD : MISSING}
            shown={material ?? (cots ? "Pick its shelf item" : "Material")}
            team={!!material}
            options={materialOptions(materials)}
            value={cots ? v.inventoryItemId : materialValue(v)}
            freeText={cots ? undefined : freeMaterial}
            onPick={(m) => {
              const picked = pickMaterial(materials, m);
              onEdit({ ...v, inventoryItemId: picked.inventoryItemId, ...(!cots && { material: picked.material }) });
            }}
          />
        )}
        {!undef && !cots && (
          <>
            <Pick className={v.process1 || v.addedProcesses.length ? FIELD : MISSING} shown={v.process1 ? machineName(v.process1) : "Machine"} options={[...machineOptions("Process"), { value: COTS_PROCESS, label: "COTS" }]} value={v.process1} onPick={(m) => onEdit({ ...v, process1: m })} />
            {v.addedProcesses.map((a, i) => (
              <span key={i} className="inline-flex items-center gap-1.5">
                <span aria-hidden className="text-muted">→</span>
                <Pick
                  className={FIELD}
                  shown={machineName(a.machine)}
                  options={machineOptions("Process").map((o) => (o.value === null ? { ...o, label: "— Remove this process —" } : o))}
                  value={a.machine}
                  onPick={(m) => onEdit({ ...v, addedProcesses: m ? v.addedProcesses.map((x, j) => (j === i ? { ...x, machine: m } : x)) : v.addedProcesses.filter((_, j) => j !== i) })}
                />
              </span>
            ))}
          </>
        )}
      </div>
      {row.reason && !changed && <p className="mt-1.5 text-xs text-muted">{row.reason}</p>}
      {unfolded && (
        <ul className="mt-2 divide-y divide-line border-t border-line">
          {row.parts.map((p) => (
            <li key={p.id} className="flex items-center gap-2 py-1.5 text-sm">
              <button type="button" onClick={() => void openPartWindow(p.id)} title="Open the part" className="press flex min-w-0 flex-1 items-center gap-2 rounded text-left hover:text-accent pointer-coarse:min-h-9">
                <span translate="no" dir="auto" className="min-w-0 truncate">{partTitle(p)}</span>
                {p.pendingName && (
                  <span translate="no" className="min-w-0 truncate text-xs text-info">→ {p.pendingName}</span>
                )}
                <span className="shrink-0 text-xs text-subtle tabular-nums">×{p.quantity}</span>
              </button>
              {n > 1 && (
                <button type="button" onClick={() => onApart(p.id)} title="Set this one up by itself" className="press shrink-0 rounded-full border border-line px-2.5 py-0.5 text-xs font-medium text-muted hover:text-fg active:scale-[0.98] pointer-coarse:min-h-9">
                  Take out
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Pick({ className, shown, team = false, options, value, freeText, onPick }: { className: string; shown: string; team?: boolean; options: Option[]; value: string | null; freeText?: (typed: string) => string; onPick: (v: string | null) => void }) {
  return (
    <Popover triggerClassName={className} trigger={<span translate={team ? "no" : undefined} className="truncate">{shown}</span>}>
      {(close) => (
        <OptionList
          options={options}
          value={value}
          placeholder="Search…"
          freeText={freeText}
          onPick={(v) => {
            onPick(v);
            close();
          }}
        />
      )}
    </Popover>
  );
}
