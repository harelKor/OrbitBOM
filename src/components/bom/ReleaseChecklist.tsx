"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { tickReleaseLine } from "@/app/(app)/release-actions";
import { Dialog } from "@/components/Dialog";
import { makeSystemDrawings } from "@/components/drawing/makeDrawings";
import { useCan } from "@/components/shell/ModeContext";
import { Checkbox } from "@/components/ui/Checkbox";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { costHint, makeDrawingsCost } from "@/config/callCosts";
import { missingFabSetup } from "@/lib/parts/fabSetup";
import { getsDrawing, mustHaveDrawing } from "@/lib/parts/kind";
import type { ReleaseTick, SystemRelease } from "@/lib/releaseChecks";
import { safeAction } from "@/lib/safeAction";
import { isUnreleased } from "@/lib/status";
import { openPartWindow } from "./PartDetailsHost";
import { ReleaseComments, ReleaseFact } from "./ReleaseNumbers";
import { Thumb } from "./Thumb";
import { partTitle, type CardPart } from "./types";

// A COTS part Release can't send to the COTS page: it has no inventory item yet.
export const unlinkedCots = (p: CardPart) => p.classification === "cots" && !p.inventoryItemId;

// A machined part with no fabrication drawing yet (made on the system page's Drawings, or
// uploaded). Prints and bought parts don't get one (Harel, 2026-12-21).
const noDrawing = (p: CardPart) => !p.hasDrawing && !p.files.some((f) => f.type === "drawing");
export const missingDrawing = (p: CardPart) => getsDrawing(p) && noDrawing(p);
export const latheWithoutDrawing = (p: CardPart) => mustHaveDrawing(p) && noDrawing(p);
// The app's drawing with its checklist (lib/drawing/checks.ts) open or never looked at. A drawing
// file has none: the shop gets that one.
const uncheckedDrawing = (p: CardPart) => getsDrawing(p) && !!p.hasDrawing && p.drawingChecksLeft !== 0 && !p.files.some((f) => f.type === "drawing");
// Its drawing was made before the part changed: the shop would print old sizes (Harel, 2026-12-24).
const staleDrawing = (p: CardPart) => getsDrawing(p) && !!p.drawingOutdated && !p.files.some((f) => f.type === "drawing");

// Why a selected part is left out of the release, or null. A part released already (in process,
// finished, ordered) keeps its status and counts: Select all → Release used to send it back to
// Released (audit 2026-11-25, BOM-4). A status menu's own Released (one part, picked on purpose:
// `bar` false) isn't held back as already released.
const ALREADY = "Already released";
export const heldBack = (p: CardPart, bar = true) =>
  bar && !isUnreleased(p) ? ALREADY : unlinkedCots(p) ? "Not linked" : missingFabSetup(p) ? "No machine or material" : isUnreleased(p) && latheWithoutDrawing(p) ? "Lathe: needs a drawing" : null;

// The Release window (Harel, 2026-10-30; by part and system, 2026-12-22). Top: the parts, each a
// thumbnail and name that opens its window, with an X that takes it out of the release (only with
// `onRemove`). Then what the app reads from them, and each system's checklist
// (src/config/checklists.ts), ticked once per BOM version. Confirm needs every line ticked.
// Used by the Release bar and by a card's status menu when the CAD Team picks Released. Without
// `parts` (a pack on a factory's or printer's page, released before) it only asks to confirm.
export function ReleaseChecklist({ count, parts = [], bar = false, onRemove, onClose, onConfirm, children }: { count: number; parts?: CardPart[]; bar?: boolean; onRemove?: (id: string) => void; onClose: () => void; onConfirm: () => void; children?: React.ReactNode }) {
  const systemIds = [...new Set(parts.filter((p) => !heldBack(p, bar)).map((p) => p.systemId).filter(Boolean))].sort();
  const [left, setLeft] = useState<Record<string, number>>({});
  const report = useCallback((id: string, n: number) => setLeft((l) => (l[id] === n ? l : { ...l, [id]: n })), []);
  const open = systemIds.reduce((sum, id) => sum + (left[id] ?? 1), 0);
  const loading = systemIds.some((id) => left[id] === undefined);
  return (
    <Dialog
      open
      onClose={onClose}
      wide
      sheet
      title={
        <>
          Release <span className="font-mono tabular-nums">{count}</span> {count === 1 ? "part" : "parts"}
        </>
      }
    >
      <div className="space-y-4">
        {children}
        {parts.length > 0 ? (
          <>
            <PartTiles parts={parts} bar={bar} onRemove={onRemove} />
            <Readiness parts={parts.filter((p) => heldBack(p, bar) !== ALREADY)} />
          </>
        ) : (
          <p className="text-sm text-muted">These parts go back to Released.</p>
        )}
        {systemIds.map((id) => (
          <SystemLines key={id} systemId={id} report={report} />
        ))}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {open > 0 && !loading && (
            <span className="mr-auto text-sm text-muted">
              <span className="font-mono tabular-nums">{open}</span> {open === 1 ? "line left to tick" : "lines left to tick"}
            </span>
          )}
          <button type="button" className="btn active:scale-[0.98]" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary active:scale-[0.98]" disabled={!count || open > 0} onClick={onConfirm}>
            Confirm Release
          </button>
        </div>
      </div>
    </Dialog>
  );
}

// What needs a look first: parts that can't go, then the ones to check, then the ready ones;
// already released ones last.
function rank(p: CardPart, bar: boolean) {
  const held = heldBack(p, bar);
  return held === ALREADY ? 3 : held ? 0 : missingDrawing(p) || staleDrawing(p) || uncheckedDrawing(p) ? 1 : 2;
}

function PartTiles({ parts, bar, onRemove }: { parts: CardPart[]; bar: boolean; onRemove?: (id: string) => void }) {
  return (
    <ul className="grid max-h-64 grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2 overflow-y-auto">
      {[...parts].sort((a, b) => rank(a, bar) - rank(b, bar)).map((p) => {
        const name = partTitle(p);
        const held = heldBack(p, bar);
        const tag = held ?? (missingDrawing(p) ? "No drawing" : staleDrawing(p) ? "Out of date" : uncheckedDrawing(p) ? "Check drawing" : null);
        const tagColor = held === ALREADY ? "text-muted" : held ? "text-rose-500" : "text-amber-500";
        return (
          <li key={p.id} className={`relative rounded-lg border bg-raised/40 ${held === ALREADY ? "border-line opacity-60" : held ? "border-rose-500/50 opacity-60" : "border-line"}`}>
            {/* Opens the part's window on top; this one stays open under it. */}
            <button type="button" onClick={() => void openPartWindow(p.id)} title={`Open ${name}`} className="press flex w-full flex-col items-center gap-1 rounded-lg p-2 hover:bg-raised active:scale-[0.98]">
              <Thumb part={p} size={72} />
              <span translate="no" className="w-full truncate text-center text-xs font-medium">{name}</span>
              {tag && <span className={`text-center text-[0.6875rem] font-semibold ${tagColor}`}>{tag}</span>}
            </button>
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(p.id)}
                aria-label={`Don't release ${name}`}
                title="Don't release this part"
                className="press absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-surface/90 text-subtle hover:bg-rose-500 hover:text-white active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9"
              >
                <Icon name="close" className="h-3.5 w-3.5" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// What the app reads from the parts themselves: only the lines their types have.
function Readiness({ parts }: { parts: CardPart[] }) {
  const made = parts.filter((p) => p.classification !== "cots");
  const bought = parts.filter((p) => p.classification === "cots");
  const drawn = parts.filter(getsDrawing);
  const stale = drawn.filter(staleDrawing);
  const rows = [
    made.length && { text: "Machine and material set", of: made.length, bad: made.filter(missingFabSetup).length, stops: true },
    drawn.length && { text: "Drawing made", of: drawn.length, bad: drawn.filter(missingDrawing).length, stops: drawn.some(latheWithoutDrawing) },
    drawn.some((p) => p.hasDrawing) && { text: "Drawing up to date", of: drawn.filter((p) => !missingDrawing(p)).length, bad: stale.length, stops: false },
    drawn.some((p) => p.hasDrawing) && { text: "Drawing checklist done", of: drawn.filter((p) => !missingDrawing(p)).length, bad: drawn.filter(uncheckedDrawing).length, stops: false },
    bought.length && { text: "Linked to an inventory item", of: bought.length, bad: bought.filter(unlinkedCots).length, stops: true },
  ].filter((r) => !!r);
  if (!rows.length) return null;
  return (
    <section>
      <h3 className="label">{parts.length === 1 ? "This part" : "These parts"}</h3>
      <ul className="mt-1">
        {rows.map((r) => (
          <li key={r.text} className="flex min-h-8 items-center gap-2 text-sm">
            <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${r.bad ? (r.stops ? "bg-rose-500" : "bg-amber-500") : "bg-emerald-500"}`}>
              {r.bad ? "!" : <CheckIcon className="h-3 w-3" />}
            </span>
            <span className="min-w-0 flex-1">{r.text}</span>
            <span className={`font-mono text-xs tabular-nums ${r.bad ? (r.stops ? "text-rose-500" : "text-amber-500") : "text-subtle"}`}>
              {r.of - r.bad}/{r.of}
            </span>
          </li>
        ))}
      </ul>
      {stale.length > 0 && <RegenerateStale parts={stale} />}
    </section>
  );
}

// The out-of-date drawings made again from here, notes and dimensions kept.
function RegenerateStale({ parts }: { parts: CardPart[] }) {
  const router = useRouter();
  const canDraw = useCan("draw");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState<[reason: string, names: string[]][]>([]);
  if (!canDraw) return null;
  // A merged row stands for its members; each has its own drawing.
  const bySystem = new Map<string, string[]>();
  for (const p of parts) if (p.systemId) bySystem.set(p.systemId, [...(bySystem.get(p.systemId) ?? []), ...(p.memberIds ?? [p.id])]);
  const count = [...bySystem.values()].flat().length;
  async function regenerate() {
    setBusy(true);
    setError(null);
    setLeft([]);
    try {
      const why = new Map<string, string[]>(); // the parts each reason is about
      const name = (id: string) => partTitle(parts.find((p) => (p.memberIds ?? [p.id]).includes(id)) ?? { displayName: null, onshapeName: null });
      for (const [systemId, ids] of bySystem)
        for (const [id, reason] of (await makeSystemDrawings(systemId, ids)).skipped) why.set(reason, [...new Set([...(why.get(reason) ?? []), name(id)])]);
      if (why.size) setLeft([...why]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      router.refresh();
    }
  }
  return (
    <div className="mt-1 space-y-2">
      <button type="button" className="btn active:scale-[0.98] pointer-coarse:min-h-9" onClick={regenerate} disabled={busy} {...costHint(makeDrawingsCost(count))}>
        {busy ? "Regenerating…" : "Regenerate the out-of-date drawings"}
      </button>
      {error && <Notice tone="error">{error}</Notice>}
      {left.length > 0 && (
        <Notice tone="warning">
          {left.map(([reason, names]) => (
            <p key={reason}>
              <span translate="no">{names.join(", ")}</span>: <span>{reason}</span>
            </p>
          ))}
        </Notice>
      )}
    </div>
  );
}

// One system's checklist at its BOM version. Folded once every line is ticked, so releasing one
// more part goes straight to Confirm.
function SystemLines({ systemId, report }: { systemId: string; report: (id: string, left: number) => void }) {
  const [data, setData] = useState<SystemRelease | null>(null);
  const [ticks, setTicks] = useState<Map<string, Omit<ReleaseTick, "line">>>(new Map());
  const [folded, setFolded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/systems/${systemId}/release-checks`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "Couldn't load the checklist.");
        if (!live) return;
        const r = body as SystemRelease;
        setData(r);
        setTicks(new Map(r.ticks.map((t) => [t.line, t])));
        setFolded(r.groups.every((g) => g.lines.every((l) => r.ticks.some((t) => t.line === l.id))));
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [systemId]);
  const lines = data?.groups.flatMap((g) => g.lines) ?? [];
  const left = lines.filter((l) => !ticks.has(l.id)).length;
  useEffect(() => {
    if (data) report(systemId, left);
  }, [data, left, report, systemId]);

  async function tick(line: string, on: boolean) {
    setError(null);
    const before = ticks.get(line);
    const put = (value?: Omit<ReleaseTick, "line">) =>
      setTicks((t) => {
        const next = new Map(t);
        if (value) next.set(line, value);
        else next.delete(line);
        return next;
      });
    put(on ? { by: null, at: new Date().toISOString() } : undefined);
    const r = await safeAction(() => tickReleaseLine(systemId, line, on));
    if (!r.error) return;
    put(before);
    setError(r.error);
  }

  return (
    <section className="rounded-lg border border-line">
      <button type="button" aria-expanded={!folded} onClick={() => setFolded((f) => !f)} className="press flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left">
        <span aria-hidden className={`text-xs text-subtle transition-transform ${folded ? "" : "rotate-90"}`}>▶</span>
        <span className="min-w-0 flex-1 truncate font-semibold">
          <span translate="no">{data?.name ?? ""}</span>
          {data?.version && <span translate="no" className="ml-2 font-mono text-xs font-normal text-subtle">{data.version}</span>}
        </span>
        {data && (
          <span className={`font-mono text-xs tabular-nums ${left ? "text-amber-500" : "text-emerald-500"}`}>
            {lines.length - left}/{lines.length}
          </span>
        )}
      </button>
      {error && <Notice tone="error" className="mx-3 mb-3">{error}</Notice>}
      {!data && !error && <p className="px-3 pb-3 text-sm text-muted">Loading the checklist…</p>}
      {data && !folded && (
        <div className="space-y-3 px-3 pb-3">
          {data.now && <ReleaseComments systemId={systemId} now={data.now} />}
          <p className="text-xs text-muted">Ticked once for each BOM version. The next one asks again.</p>
          {data.groups.map((g) => (
            <div key={g.id}>
              <h4 className="label">{g.title}</h4>
              {g.lines.map((l) => {
                const t = ticks.get(l.id);
                return (
                  <div key={l.id} className="flex flex-wrap items-center gap-x-2">
                    <Checkbox checked={!!t} onChange={(on) => void tick(l.id, on)}>
                      <span className={t ? "text-muted" : ""}>{l.text}</span>
                    </Checkbox>
                    {l.mentor && !t && <span className="rounded-full bg-violet-500/10 px-2 py-0.5 text-[0.6875rem] font-semibold text-violet-500">With a mentor or CAD lead</span>}
                    {t?.by && (
                      <span className="ml-auto text-xs text-subtle">
                        <span translate="no">{t.by}</span>, <LocalTime at={t.at} />
                      </span>
                    )}
                    {data.now && <ReleaseFact line={l.id} now={data.now} />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
