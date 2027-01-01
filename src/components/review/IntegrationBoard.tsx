"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { saveIntegration } from "@/app/(app)/robots/[robotId]/cad-review/versionActions";
import { askCheck, dropCheck, useCheckRun } from "@/components/check/checkRun";
import { Dialog } from "@/components/Dialog";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { toast } from "@/components/ui/Toaster";
import { integrationName, isLate, kgChange, movedSince, overLimits, type RobotNumbers, type SystemNumbers } from "@/lib/reviews/integration";
import { scopedMessage, scopedTitle } from "@/lib/robotScope";
import { safeAction } from "@/lib/safeAction";
import type { VersionTarget } from "./versionView";

// The Integration board (Harel, 2026-12-29): in CAD week the whole robot is put together two or three
// times a day, and each time started with "who updated?" in Slack. One row per system: updated since
// the last integration or not, its weight against its budget, its open comments. Save integration
// keeps a robot version with these numbers, so the next board says what changed.
// Beside its button, What changed compares now with that saved version, one press.

export type PageTools = { toNow: () => void; compare: (t: VersionTarget) => void; openComments: (systemId: string | null) => void };

async function readNumbers(robotId: string): Promise<RobotNumbers> {
  const res = await fetch(`/api/robots/${robotId}/integration`, { cache: "no-store" }).catch(() => null);
  const body = await res?.json().catch(() => null);
  if (!res?.ok || !body) throw new Error(body?.error ?? "Couldn't load the numbers. Check the connection.");
  return body as RobotNumbers;
}

// Now against the last saved integration (or the newest robot version). Null: nothing was updated since.
// A system on one side only by its link (unlinked since, or on a workspace) can't be drawn there.
function sinceBase(n: RobotNumbers): VersionTarget | null {
  const now = n.systems.flatMap((s) => (s.ref ? [{ owner: s.id, ref: s.ref }] : []));
  const then = (n.base?.entries ?? []).filter((e) => now.some((x) => x.owner === e.owner));
  if (!n.base || !then.length || !movedSince(now, then).length) return null;
  return { mode: "compare", a: { key: "current", label: "Current", at: null, entries: now }, b: { key: `rv:${n.base.id}`, label: n.base.name, at: n.base.at, entries: then } };
}

export function IntegrationButtons({ robotId, robotLabel, hasBase, hasModel, canSync, canCheck, page }: { robotId: string; robotLabel: string | null; hasBase: boolean; hasModel: boolean; canSync: boolean; canCheck: boolean; page: PageTools }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const compare = (n: RobotNumbers) => {
    const target = sinceBase(n);
    if (!target) return toast(n.last ? "Nothing was updated since the last integration" : "Nothing was updated since the newest robot version");
    setOpen(false);
    page.compare(target);
  };
  const whatChanged = async () => {
    setBusy(true);
    try {
      compare(await readNumbers(robotId));
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex gap-2">
      <button type="button" className="btn h-10 flex-1 justify-center whitespace-nowrap active:scale-[0.98]" onClick={() => setOpen(true)}>
        <Icon name="layers" />
        <span>Integration</span>
      </button>
      {hasBase && (
        <button type="button" className="btn h-10 flex-1 justify-center whitespace-nowrap active:scale-[0.98]" disabled={busy} onClick={() => void whatChanged()} title="What changed in 3D since the last integration">
          <Icon name="history" />
          <span>What changed</span>
        </button>
      )}
      {open && <Board robotId={robotId} robotLabel={robotLabel} hasModel={hasModel} canSync={canSync} canCheck={canCheck} onClose={() => setOpen(false)} onCompare={compare} onCheck={() => {
        page.toNow(); // the check weighs what's drawn
        askCheck();
      }} onComments={(id) => {
        setOpen(false);
        page.openComments(id);
      }} />}
    </div>
  );
}

const amber = "text-warn";
const red = "text-bad";

function Board({ robotId, robotLabel, hasModel, canSync, canCheck, onClose, onCompare, onCheck, onComments }: { robotId: string; robotLabel: string | null; hasModel: boolean; canSync: boolean; canCheck: boolean; onClose: () => void; onCompare: (n: RobotNumbers) => void; onCheck: () => void; onComments: (systemId: string | null) => void }) {
  const [data, setData] = useState<{ n: RobotNumbers; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const run = useCheckRun();
  const live = useRef(true);
  const load = useCallback(() => {
    readNumbers(robotId).then(
      (n) => {
        if (!live.current) return;
        setData({ n, name: integrationName(n.next, new Date()) });
        setError(null);
      },
      (e: Error) => live.current && setError(e.message),
    );
  }, [robotId]);
  // When it opens, and again when a check run from here is done.
  useEffect(() => {
    live.current = true;
    load();
    return () => {
      live.current = false;
    };
  }, [load, run.count]);
  useEffect(() => () => void dropCheck(), []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const r = await safeAction(() => saveIntegration(robotId, name));
    setSaving(false);
    if (r.error) return toast(scopedMessage(r.error, robotLabel), true);
    toast(scopedMessage("Integration saved", robotLabel));
    onClose();
  };

  const n = data?.n;
  const linked = n?.systems.filter((s) => s.linked) ?? [];
  const late = linked.filter((s) => isLate(s.updated, n!.last));
  const running = run.asked || !!run.progress;
  return (
    <Dialog open onClose={onClose} title={scopedTitle("Integration", robotLabel)} width="w-[min(48rem,calc(100vw-2rem))]" sheet>
      {!n ? (
        <div className="text-sm text-muted">
          {error ? (
            <span className="flex flex-wrap items-center gap-3">
              <span>{error}</span>
              <button type="button" className="btn active:scale-[0.98]" onClick={load}>
                Retry
              </button>
            </span>
          ) : (
            "Loading…"
          )}
        </div>
      ) : (
        <form onSubmit={save} className="-m-5 max-sm:-mx-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-5 py-3 text-sm max-sm:px-4">
            {n.last ? (
              <>
                <p className={`min-w-0 flex-1 basis-60 font-semibold ${late.length ? amber : "text-ok"}`}>
                  <span className="block tabular-nums">{!late.length ? "Every system was updated since the last integration" : `${late.length} of ${linked.length} systems not updated since the last integration`}</span>
                  <span className="block text-xs font-normal text-subtle">
                    <span translate="no">{n.last.name}</span>
                    {n.last.by && <span translate="no"> · {n.last.by}</span>} · <LocalTime at={n.last.at} style="ago" />
                  </span>
                </p>
                <button type="button" className="btn active:scale-[0.98]" onClick={() => onCompare(n)}>
                  <Icon name="history" />
                  <span>What changed</span>
                </button>
              </>
            ) : (
              <p className="text-muted">No integration saved yet. From the first one on, the systems not updated since are orange.</p>
            )}
          </div>
          <ul className="divide-y divide-line">
            {n.systems.map((s) => (
              <Row key={s.id} s={s} n={n} onComments={onComments} />
            ))}
            {n.robotOpen > 0 && (
              <li className="flex items-center gap-3 px-5 py-2 text-sm max-sm:px-4 sm:min-h-12">
                <span className="min-w-0 flex-1 font-semibold">On the whole robot</span>
                <OpenComments n={n.robotOpen} onClick={() => onComments(null)} />
              </li>
            )}
            {!n.systems.length && <li className="px-5 py-4 text-sm text-muted">No systems yet.</li>}
          </ul>
          <div className="space-y-3 border-t border-line bg-raised/40 px-5 py-4 max-sm:px-4">
            <Total n={n} />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
              {n.check ? (
                <span className={`he-rtl min-w-0 flex-1 basis-60 text-left ${n.check.moved ? amber : "text-subtle"}`}>
                  <span>Design check</span> <LocalTime at={n.check.at} style="ago" />
                  {n.check.moved && <span>, the 3D model changed since</span>}
                </span>
              ) : (
                <span className={`min-w-0 flex-1 basis-60 ${amber}`}>No Design check yet, so no weights</span>
              )}
              {canCheck && hasModel && (n.check?.moved !== false || running) && (
                <button type="button" className="btn tabular-nums active:scale-[0.98]" disabled={running} onClick={onCheck}>
                  {run.progress && run.progress.total > 1 ? `Checking… ${Math.round((100 * run.progress.done) / run.progress.total)}%` : running ? "Checking…" : "Run Design check"}
                </button>
              )}
            </div>
            {run.failed && <p className={`text-sm ${red}`}>{run.failed}</p>}
            {canSync && linked.length > 0 && (
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-0 flex-1 basis-56">
                  <span className="label">Name</span>
                  <input className="input h-11" value={name} maxLength={120} placeholder={data.name} onChange={(e) => setName(e.target.value)} />
                </label>
                <button className="btn-primary h-11 justify-center active:scale-[0.98] max-sm:w-full" disabled={saving || running} title="Keeps the whole robot as it is now, with these numbers">
                  {saving ? "Saving…" : "Save integration"}
                </button>
              </div>
            )}
          </div>
        </form>
      )}
    </Dialog>
  );
}

function Total({ n }: { n: RobotNumbers }) {
  const over = overLimits(n).weight;
  const change = n.last && kgChange(n.totalKg, n.last.numbers.totalKg);
  const limit = n.limits.weightKg;
  return (
    <div className="flex items-baseline gap-3">
      <span className="flex-1 font-semibold">
        <span>Total weight</span>
        {n.totalKg != null && !!n.wiringKg && <span className="block text-xs font-normal text-subtle tabular-nums">{`With ${n.wiringKg.toFixed(2)} kg of wiring`}</span>}
      </span>
      {change ? <Change kg={change} /> : null}
      <span className={`text-lg font-semibold tabular-nums ${n.totalKg == null ? "text-subtle" : over ? red : n.check?.moved ? amber : ""}`}>
        <Kg kg={n.totalKg} of={limit} />
      </span>
    </div>
  );
}

const Kg = ({ kg, of }: { kg: number | null; of?: number | null }) =>
  kg == null ? (
    <span>{of ? `– / ${of} kg` : "–"}</span>
  ) : (
    <span className="whitespace-nowrap">
      <span>{kg.toFixed(2)}</span>
      {of ? <span> / {of}</span> : null} <span>kg</span>
    </span>
  );

const Change = ({ kg }: { kg: number }) => (
  <span className="text-xs whitespace-nowrap text-subtle tabular-nums" title="Since the last integration">
    {kg > 0 ? "+" : "−"}
    {Math.abs(kg).toFixed(2)}
  </span>
);

const OpenComments = ({ n, onClick }: { n: number; onClick: () => void }) => (
  <button type="button" onClick={onClick} title="Read them" className="press flex min-h-8 shrink-0 items-center rounded-full bg-amber-500/15 px-2.5 text-xs font-semibold text-warn tabular-nums hover:bg-amber-500/25 active:scale-[0.98] pointer-coarse:min-h-9">
    {n === 1 ? "1 comment" : `${n} comments`}
  </button>
);

// Laptop: one line. Phone: name and weight, under them who updated it and its comments.
function Row({ s, n, onComments }: { s: SystemNumbers; n: RobotNumbers; onComments: (id: string) => void }) {
  if (!s.linked)
    return (
      <li className="flex items-center gap-3 px-5 py-2.5 text-sm text-subtle max-sm:px-4">
        <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">{s.name}</span>
        <span className="text-xs">Not linked to Onshape</span>
      </li>
    );
  const late = isLate(s.updated, n.last);
  const over = s.kg != null && !!s.budgetKg && s.kg > s.budgetKg;
  const change = n.last && !s.leftOut ? kgChange(s.kg, n.last.numbers.systems[s.id]?.kg) : null;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-5 py-2 text-sm max-sm:px-4 sm:min-h-12 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_10.5rem_7rem]">
      <span translate="no" dir="auto" className="truncate font-semibold">{s.name}</span>
      <span className={`flex min-w-0 items-center gap-1.5 max-sm:order-3 max-sm:text-xs ${late ? `font-semibold ${amber}` : "text-fg-2"}`}>
        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${late ? "bg-amber-500" : n.last ? "bg-emerald-500" : "bg-line-strong"}`} />
        <span className="he-rtl min-w-0 truncate" title={s.updated?.label ?? undefined}>
          {s.updated ? (
            <>
              {late && <span>Not updated: </span>}
              <LocalTime at={s.updated.at} style="ago" />
              {s.updated.by && <span translate="no"> · {s.updated.by}</span>}
            </>
          ) : (
            <span>Never updated</span>
          )}
        </span>
      </span>
      <span className={`text-right tabular-nums ${s.leftOut || s.kg == null ? "text-subtle" : over ? `font-semibold ${red}` : n.check?.moved ? amber : ""}`}>
        {s.leftOut ? (
          <span className="text-xs">Not in the weight</span>
        ) : (
          <>
            {change ? <><Change kg={change} /> </> : null}
            <Kg kg={s.kg} of={s.budgetKg} />
          </>
        )}
      </span>
      <span className="flex justify-end max-sm:order-4">
        {s.open ? (
          <OpenComments n={s.open} onClick={() => onComments(s.id)} />
        ) : (
          <span className="px-2.5 text-xs text-subtle">No comments</span>
        )}
      </span>
    </li>
  );
}
