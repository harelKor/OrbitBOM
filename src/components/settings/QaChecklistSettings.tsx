"use client";

import { useState, useTransition } from "react";
import { addQaLine, deleteQaLine, moveQaLine, updateQaLine } from "@/app/(app)/qa-actions";
import { Popover } from "@/components/bom/Popover";
import { Notice } from "@/components/ui/Notice";
import { askConfirm } from "@/components/ui/useConfirm";
import { CATEGORY_GROUPS } from "@/config/inventory";
import { MACHINES, getMachine } from "@/config/machines";
import type { QaRule } from "@/db/schema";
import type { InvCategory } from "@/lib/inventory/categories";
import { ruleText } from "@/lib/qa/checklist";
import { safeAction } from "@/lib/safeAction";

export type QaLineRow = { id: string; text: string; measure: boolean; rule: QaRule };

// Settings → QA checklists (Harel, 2026-12-17): the team's lines, in the order they're checked.
// Each line's rule picks the parts it is for (lib/qa/checklist.ts); a part's drawing marks and its
// own lines are added on top in its QA window.
export function QaChecklistSettings({ lines, categories }: { lines: QaLineRow[]; categories: InvCategory[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [measure, setMeasure] = useState(false);
  const [rule, setRule] = useState<QaRule>({});
  const run = (fn: () => Promise<{ error?: string }>, then?: () => void) =>
    start(async () => {
      const r = await safeAction(fn);
      setError(r.error ?? null);
      if (!r.error) then?.();
    });
  const names = {
    machine: (id: string) => getMachine(id)?.name ?? id,
    group: (id: string) => CATEGORY_GROUPS.find((g) => g.id === id)?.short ?? id,
    category: (id: string) => categories.find((c) => c.id === id)?.label ?? id,
  };
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted">
        What CAD checks before approving a part&apos;s QA. Every line a part gets must pass, or it goes back to Reproduction or Secondary Production. &ldquo;For&rdquo; picks the parts: made or bought, the machines it went through, the kind of
        material or item. A part also gets the sizes marked &ldquo;Check at QA&rdquo; on its drawing and any lines added in its window. A <span className="font-semibold">measured</span> line asks for the size found.
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      <ol className="space-y-2">
        {lines.map((l, i) => (
          <li key={l.id} className="panel flex flex-wrap items-center gap-2 p-2 transition-colors duration-150 hover:border-sky-400/40">
            <span className="w-6 text-center font-mono text-xs text-subtle tabular-nums">{i + 1}</span>
            <LineText value={l.text} onSave={(v) => run(() => updateQaLine(l.id, { text: v }))} />
            <MeasureToggle on={l.measure} onChange={(v) => run(() => updateQaLine(l.id, { measure: v }))} />
            <RuleButton rule={l.rule} categories={categories} label={ruleText(l.rule, names)} onSave={(r) => run(() => updateQaLine(l.id, { rule: r }))} />
            <span className="ml-auto flex gap-1">
              <Small label="Move up" disabled={i === 0 || pending} onClick={() => run(() => moveQaLine(l.id, -1))}>
                ↑
              </Small>
              <Small label="Move down" disabled={i === lines.length - 1 || pending} onClick={() => run(() => moveQaLine(l.id, 1))}>
                ↓
              </Small>
              <Small
                label={`Delete "${l.text}"`}
                danger
                onClick={async () => {
                  if (await askConfirm({ title: `Delete "${l.text}"?`, body: "QAs already done keep it as it was checked.", confirm: "Delete", danger: true })) run(() => deleteQaLine(l.id));
                }}
              >
                ✕
              </Small>
            </span>
          </li>
        ))}
        {!lines.length && <p className="text-sm text-muted">No lines yet: parts are checked against their drawing&apos;s marks and their own lines only.</p>}
      </ol>
      <form
        className="panel flex flex-wrap items-center gap-2 p-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => addQaLine({ text, measure, rule }),
            () => {
              setText("");
              setMeasure(false);
            },
          );
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="New line, e.g. Edges deburred" maxLength={200} className="input min-h-11 min-w-0 flex-1 basis-64" />
        <MeasureToggle on={measure} onChange={setMeasure} />
        <RuleButton rule={rule} categories={categories} label={ruleText(rule, names)} onSave={setRule} />
        <button className="btn min-h-11 active:scale-[0.98]" disabled={pending || !text.trim()}>
          + Add line
        </button>
      </form>
    </div>
  );
}

function LineText({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <input
      value={text}
      aria-label="Line to check"
      maxLength={200}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => (text.trim() && text.trim() !== value ? onSave(text) : setText(value))}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setText(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
      className="input min-h-9 min-w-0 flex-1 basis-56 border-transparent bg-transparent text-sm font-semibold hover:border-line-strong focus:border-accent"
    />
  );
}

function MeasureToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      title="The checker types the size measured"
      className={`press min-h-9 rounded-full border px-2.5 text-xs font-semibold active:scale-[0.98] ${on ? "border-sky-400/50 bg-sky-500/10 text-accent" : "border-dashed border-line-strong text-muted"}`}
    >
      {on ? "Measured" : "Tick only"}
    </button>
  );
}

function Small({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`press flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line text-sm hover:bg-raised active:scale-[0.98] disabled:opacity-30 ${danger ? "text-rose-600" : "text-fg-2"}`}
    >
      {children}
    </button>
  );
}

// Which parts a line is for: made / bought, machines, and the kind of material or item (category
// groups and categories, any of them).
function RuleButton({ rule, categories, label, onSave }: { rule: QaRule; categories: InvCategory[]; label: string; onSave: (r: QaRule) => void }) {
  const toggle = (list: string[] | undefined, id: string) => {
    const now = list ?? [];
    const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
    return next.length ? next : undefined;
  };
  const set = (patch: Partial<QaRule>) => onSave(Object.fromEntries(Object.entries({ ...rule, ...patch }).filter(([, v]) => v !== undefined)) as QaRule);
  const chip = (on: boolean) => `press min-h-8 rounded-full border px-2.5 text-xs font-semibold active:scale-[0.98] pointer-coarse:min-h-9 ${on ? "border-sky-400/60 bg-sky-500/10 text-accent" : "border-line text-fg-2 hover:border-line-strong"}`;
  const any = !!(rule.type || rule.machines?.length || rule.groups?.length || rule.categories?.length);
  return (
    <Popover
      hideCaret
      width={340}
      triggerClassName={`press min-h-9 max-w-full truncate rounded-full border px-2.5 text-xs font-semibold active:scale-[0.98] ${any ? "border-sky-400/50 text-accent" : "border-dashed border-line-strong text-muted"}`}
      trigger={<span title={`For: ${label}`}>For: {label}</span>}
    >
      {() => (
        <div className="max-h-[65vh] space-y-3 overflow-y-auto p-2 text-sm">
          <div className="space-y-1">
            <div className="label">Parts</div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  [undefined, "All"],
                  ["made", "Made"],
                  ["cots", "Bought"],
                ] as const
              ).map(([v, l]) => (
                <button key={l} type="button" className={chip(rule.type === v)} onClick={() => set({ type: v })}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          {rule.type !== "cots" && (
            <div className="space-y-1">
              <div className="label">Went through any of</div>
              <div className="flex flex-wrap gap-1.5">
                {MACHINES.map((m) => (
                  <button key={m.id} type="button" className={chip(!!rule.machines?.includes(m.id))} onClick={() => set({ machines: toggle(rule.machines, m.id) })}>
                    {m.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="space-y-2">
            <div className="label">{rule.type === "cots" ? "Item is any of" : "Material or item is any of"}</div>
            {CATEGORY_GROUPS.map((g) => {
              const inGroup = categories.filter((c) => c.group === g.id);
              if (!inGroup.length) return null;
              return (
                <div key={g.id} className="space-y-1">
                  <button type="button" className={chip(!!rule.groups?.includes(g.id))} onClick={() => set({ groups: toggle(rule.groups, g.id) })}>
                    All <span translate="no">{g.label}</span>
                  </button>
                  <div className="ml-3 flex flex-wrap gap-1.5">
                    {inGroup.map((c) => (
                      <button key={c.id} type="button" className={chip(!!rule.categories?.includes(c.id))} onClick={() => set({ categories: toggle(rule.categories, c.id) })}>
                        <span translate="no">{c.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-subtle">Nothing picked in a row = any. A machine counts once its work is done: a line for Bending waits for the QA after bending.</p>
        </div>
      )}
    </Popover>
  );
}
