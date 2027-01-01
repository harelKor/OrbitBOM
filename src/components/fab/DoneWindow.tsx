"use client";
import { midStatus } from "@/config/statuses";
import { celebrate } from "@/components/ui/celebrate";

import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { partTitle, type CardPart } from "@/components/bom/types";
import type { BatchStockInfo } from "@/lib/fab/stockPlan";
import type { PartChanges } from "@/lib/parts/changes";
import { OffcutChoice, type OffcutAnswer } from "./BatchStockWindow";
import { useJobs } from "./useJobs";
import { doneSaves, hasPocketLeft, type DoneWhere } from "./workModel";

const SHOW_SIZES = 3; // parts at most: a long list isn't read
const NO_IDS: string[] = [];

// After "All made" (or the last "+1 made") on a Work card: one window in place of three in a row (Harel,
// 2026-12-30): where the parts go (QA, or Post Processing first), that they're put in their place there,
// and the batch's offcut when this count finished its sheet. Each answer comes ready the way the old
// windows' first button had it, so a member who agrees presses Confirm once. The count is saved
// already, held at the machine, so closing this loses nothing: the card offers Move to QA again.
export function DoneWindow({
  parts,
  pick,
  offcut,
  onConfirm,
  onUndo,
  onClose,
}: {
  parts: CardPart[]; // the ones made, held at their machine
  pick: "qa" | "pp"; // where they go unless changed
  offcut: { batchId: string; info: BatchStockInfo } | null; // the sheet this count finished
  onConfirm: (saves: { ids: string[]; changes: PartChanges }[], offcut: OffcutAnswer) => void;
  onUndo?: () => void; // the count was a mistake: back to what it was
  onClose: () => void;
}) {
  // A pocket the laser left is milled first: those start on P-P (Harel, 2027-01-01).
  const pockets = parts.filter(hasPocketLeft);
  const [top, setTop] = useState(pockets.length === parts.length ? "pp" : pick);
  const [own, setOwn] = useState<Readonly<Record<string, DoneWhere>>>(() => Object.fromEntries(top === "qa" ? pockets.map((p) => [p.id, "pp" as const]) : []));
  // The sizes CAD checks next, so a wrong one is found here and not tomorrow (Harel, 2027-01-01).
  const jobs = useJobs(parts.length <= SHOW_SIZES ? parts.map((p) => p.id) : NO_IDS);
  const [put, setPut] = useState({ qa: true, pp: true });
  const [each, setEach] = useState(false);
  const [answer, setAnswer] = useState<OffcutAnswer>({ later: true, asked: false });
  const whereOf = (p: CardPart) => own[p.id] ?? top;
  const toQa = parts.filter((p) => whereOf(p) === "qa");
  const toPost = parts.filter((p) => whereOf(p) === "pp");
  const systems = [...new Set(toQa.map((p) => p.systemName))].map((name) => ({ name, count: toQa.filter((p) => p.systemName === name).length }));
  const changed = parts.filter((p) => own[p.id] && own[p.id] !== top).length;
  const big = "min-h-12 w-full justify-center text-base font-bold active:scale-[0.98]";
  const choose = (where: "qa" | "pp") => {
    setTop(where);
    setOwn({});
  };
  const confirm = () => {
    onConfirm(doneSaves(parts, whereOf, put), offcut ? answer : null);
    celebrate();
  };
  const tick = (on: boolean, set: (on: boolean) => void, label: React.ReactNode) => (
    <label className="press flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line px-3 py-2 text-sm font-semibold active:scale-[0.98]">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="h-5 w-5 shrink-0 accent-[var(--color-accent)]" />
      <span className="min-w-0 flex-1">{label}</span>
    </label>
  );
  return (
    <Dialog open onClose={onClose} title="Where do they go?" sheet>
      <div className="space-y-3">
        <p className="text-sm text-fg-2">{parts.length === 1 ? "The part is made. CAD checks it next." : `All ${parts.length} parts are made. CAD checks them next.`}</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={top === "qa"} className={`${top === "qa" ? "btn-primary" : "btn"} ${big}`} onClick={() => choose("qa")}>
            Move to QA
          </button>
          <button type="button" aria-pressed={top === "pp"} className={`${top === "pp" ? "btn-primary" : "btn"} ${big}`} onClick={() => choose("pp")}>
            P-P first
          </button>
        </div>
        {pockets.length > 0 && <p className="text-sm font-semibold text-warn">{pockets.length === 1 && parts.length === 1 ? "The laser doesn't cut its pocket, so it goes to P-P first." : `With a pocket the laser doesn't cut, so P-P first: ${pockets.length}`}</p>}
        {toQa.map((p) => {
          const sizes = jobs?.[p.id]?.sizes ?? [];
          return sizes.length ? (
            <div key={p.id} className="rounded-xl border border-line px-3 py-2 text-sm">
              <p className="text-xs text-muted">
                <span>CAD checks</span>
                {parts.length > 1 && <span translate="no" dir="auto">{` · ${partTitle(p)}`}</span>}
              </p>
              <p translate="no" dir="ltr" className="font-mono font-semibold break-words text-fg tabular-nums">{sizes.slice(0, 6).join(" · ")}{sizes.length > 6 ? " …" : ""}</p>
            </div>
          ) : null;
        })}
        {toQa.length > 0 &&
          tick(
            put.qa,
            (qa) => setPut((p) => ({ ...p, qa })),
            systems.length === 1 ? (
              `In ${systems[0].name} QA Drawer`
            ) : (
              <>
                In their QA drawers
                <span className="mt-0.5 block text-xs font-normal text-muted">
                  {systems.map((s) => (
                    <span key={s.name} className="mr-3 inline-block tabular-nums">
                      <span translate="no">{s.name}</span> · {s.count}
                    </span>
                  ))}
                </span>
              </>
            ),
          )}
        {toPost.length > 0 && tick(put.pp, (pp) => setPut((p) => ({ ...p, pp })), "In the P-P Box")}
        {parts.length > 1 && (
          <div>
            <button type="button" aria-expanded={each} onClick={() => setEach(!each)} className="press min-h-9 text-sm font-semibold text-accent hover:underline active:scale-[0.98] pointer-coarse:min-h-11">
              {changed ? `Each part (${changed} changed)` : "Each part"}
            </button>
            {each && (
              <ul className="mt-1 divide-y divide-line rounded-xl border border-line">
                {parts.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 px-3 py-1.5">
                    <span translate="no" dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold" title={partTitle(p)}>
                      {partTitle(p)}
                    </span>
                    <Where value={whereOf(p)} onChange={(w) => setOwn((o) => ({ ...o, [p.id]: w }))} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {offcut && <OffcutChoice batchId={offcut.batchId} info={offcut.info} onAnswer={setAnswer} />}
        <button type="button" autoFocus disabled={!!offcut && answer === null} className={`btn-primary ${big}`} onClick={confirm}>
          Confirm
        </button>
        <button type="button" className="press min-h-9 w-full text-sm font-semibold text-muted hover:text-fg active:scale-[0.98] pointer-coarse:min-h-11" onClick={onClose}>
          Not yet
        </button>
        {onUndo && (
          <button type="button" className="press min-h-9 w-full text-sm font-semibold text-bad hover:underline active:scale-[0.98] pointer-coarse:min-h-11" onClick={onUndo}>
            Not made, undo
          </button>
        )}
      </div>
    </Dialog>
  );
}

const WHERE: { value: DoneWhere; label: string }[] = [
  { value: "qa", label: "QA" },
  { value: "pp", label: midStatus("Post Processing") },
  { value: "skip", label: "Not yet" },
];

function Where({ value, onChange }: { value: DoneWhere; onChange: (w: DoneWhere) => void }) {
  return (
    <span className="flex shrink-0 gap-1" role="group" aria-label="Where it goes">
      {WHERE.map((w) => (
        <button
          key={w.value}
          type="button"
          aria-pressed={value === w.value}
          onClick={() => onChange(w.value)}
          className={`press min-h-9 rounded-lg border px-2.5 text-xs font-bold active:scale-[0.98] pointer-coarse:min-h-11 ${value === w.value ? "border-accent bg-accent text-white" : "border-line-strong text-fg-2"}`}
        >
          {w.label}
        </button>
      ))}
    </span>
  );
}
