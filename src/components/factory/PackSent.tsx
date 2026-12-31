"use client";

import { useState, useTransition } from "react";
import { markPackSent, packCame, packDownloaded } from "@/app/(app)/groups/actions";
import { downloadExport } from "@/components/bom/downloadExport";
import { ArrivedLinesWindow } from "@/components/cots/ArrivedWindow";
import { useCan, useMode } from "@/components/shell/ModeContext";
import { pickableStatuses } from "@/components/shell/mode";
import { LocalTime } from "@/components/ui/LocalTime";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { getMachine } from "@/config/machines";
import { cameOf, type PackView, type SentLine } from "@/lib/factory/packSent";
import { safeAction } from "@/lib/safeAction";

// A factory pack after its zip is downloaded (Harel, 2026-12-31): "Sent to Zivudim?", then what was sent,
// what came of it and what CAD changed since.

type Pack = { id: string; machine: string | null };
const factoryName = (pack: Pack) => getMachine(pack.machine ?? "")?.name ?? "the factory";

// Who may say it went out or came: whoever sets In Factory there (the Build Team, an admin in Edit).
export function useWorksFactory() {
  const { mode } = useMode();
  return useCan("work") && (pickableStatuses(mode, "factory")?.includes("In Factory") ?? true);
}

async function askSent(pack: Pack, ask: NonNullable<PackView["ask"]>) {
  const name = factoryName(pack);
  const yes = await askConfirm({
    title: `Sent to ${name}?`,
    body: ask.parts === 1 ? "The zip has 1 part. It goes In Factory." : `The zip has ${ask.parts} parts. They go In Factory.`,
    confirm: "Yes, sent",
    cancel: "Not yet",
  });
  if (!yes) return;
  const r = await safeAction(() => markPackSent(pack.id, ask.at));
  if (r.error) toast(r.error, true);
}

// The pack's zip, then the question. "Not yet" leaves it as a button in the open pack.
export async function downloadPack(pack: Pack, asks: boolean) {
  if (!(await downloadExport(`/api/groups/${pack.id}/zip`, "POST"))) return;
  const r = await safeAction(() => packDownloaded(pack.id));
  if (asks && r.ask) await askSent(pack, r.ask);
}

const PILL = "press flex min-h-8 items-center gap-1 self-start rounded-full bg-amber-400 px-2.5 text-xs font-bold text-slate-950 hover:bg-amber-300 active:scale-[0.98] disabled:opacity-50 pointer-coarse:min-h-9";
export function SentButton({ pack, ask }: { pack: Pack; ask: PackView["ask"] }) {
  const works = useWorksFactory();
  const [busy, start] = useTransition();
  if (!ask || !works) return null;
  return (
    <button type="button" className={PILL} disabled={busy} onClick={() => start(() => askSent(pack, ask))}>
      {`Sent to ${factoryName(pack)}?`}
    </button>
  );
}

// "Zivudim has V70, the part is now V72".
function Changes({ line, factory }: { line: SentLine; factory: string }) {
  const c = line.changed;
  if (!c) return null;
  return (
    <div className="space-y-0.5 text-xs font-semibold text-bad">
      {c.gone ? (
        <p>{`${factory} has it, the BOM doesn't any more`}</p>
      ) : (
        <>
          {c.shape && <p>{line.version && c.now && line.version !== c.now ? `${factory} has ${line.version}, the part is now ${c.now}` : `Its shape changed since it went to ${factory}`}</p>}
          {c.quantity !== null && <p>{`The amount is now ${c.quantity}`}</p>}
        </>
      )}
    </div>
  );
}

// In the open pack: what the factory has.
export function SentList({ pack, view }: { pack: Pack; view: PackView }) {
  const works = useWorksFactory();
  const [ticking, setTicking] = useState(false);
  const [busy, start] = useTransition();
  if (!view.at) return null;
  const factory = factoryName(pack);
  const { came, of } = cameOf(view);
  const left = view.lines.filter((l) => l.there && l.came < l.quantity);
  const save = (more: Map<string, number>) =>
    start(async () => {
      const r = await safeAction(() => packCame(pack.id, view.stamp, [...more].filter(([, n]) => n > 0)));
      if (r.error) toast(r.error, true);
    });
  const row = (l: SentLine) => (
    <li key={l.partId} className="py-1.5">
      <div className="flex items-baseline gap-2">
        <span dir="auto" translate="no" className="min-w-0 flex-1 truncate font-semibold text-fg">{l.name}</span>
        {l.version && <span translate="no" className="shrink-0 text-muted">{l.version}</span>}
        <span dir="ltr" className={`shrink-0 font-mono font-bold tabular-nums ${l.came >= l.quantity ? "text-ok" : "text-fg"}`}>{`${l.came}/${l.quantity}`}</span>
      </div>
      <Changes line={l} factory={factory} />
    </li>
  );
  const changed = view.lines.filter((l) => l.changed);
  const same = view.lines.filter((l) => !l.changed);
  return (
    <div className="space-y-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-semibold text-fg">{`Sent to ${factory}`}</span>
        <span className="text-muted"><LocalTime at={view.at} style="day" /></span>
        <span className="font-semibold text-fg tabular-nums">{`${came} of ${of} came`}</span>
        {works && left.length > 0 && (
          <button type="button" className="btn ml-auto min-h-9 px-3 text-xs font-bold active:scale-[0.98] pointer-coarse:min-h-11" disabled={busy} onClick={() => setTicking(true)}>
            What came?
          </button>
        )}
      </div>
      {changed.length > 0 && <ul className="divide-y divide-line">{changed.map(row)}</ul>}
      {same.length > 0 && (
        <details>
          <summary className="press flex min-h-9 cursor-pointer items-center font-semibold text-accent">{same.length === 1 ? "1 part as it was sent" : `${same.length} parts as they were sent`}</summary>
          <ul className="divide-y divide-line">{same.map(row)}</ul>
        </details>
      )}
      {ticking && (
        <ArrivedLinesWindow
          title={null}
          note="Or set how many of each came. The rest stays at the factory."
          lines={left.map((l) => ({ key: l.partId, title: l.name, total: l.quantity - l.came }))}
          onAll={() => save(new Map(left.map((l) => [l.partId, l.quantity - l.came])))}
          onSave={save}
          onClose={() => setTicking(false)}
        />
      )}
    </div>
  );
}
