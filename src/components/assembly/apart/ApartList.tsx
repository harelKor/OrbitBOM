"use client";

import { memo, useCallback, useEffect, useState } from "react";
import type { SceneTools } from "@/components/dashboard/ModelCanvas";
import { useLang } from "@/components/shell/Hebrew";
import { Checkbox } from "@/components/ui/Checkbox";
import { Icon } from "@/components/ui/Icon";
import { canJoin, copiesOfGroup, copiesOfTake, inOrder, join, rename, shortName, split, titleOf, type Group, type Lang } from "@/lib/assembly/apart";
import type { Apart } from "./useApart";

// Beside the 3D: what came off as steps, in the order they will be built (the last thing off goes first).
export function ApartList({ apart, nameOf, before, tools, saving, canSave, onSave, onStartOver }: { apart: Apart; nameOf: (c: string) => string; before: number; tools: SceneTools | null; saving: boolean; canSave: boolean; onSave: () => void; onStartOver: () => void }) {
  const { own, sub, left, change, reorder, enter } = apart;
  const [open, setOpen] = useState<string | null>(null);
  const lang = useLang();
  const steps = inOrder(own);
  const first = before + (left.size && steps.length ? 1 : 0) + 1;
  // A card under the mouse shows its parts where they belong. What left the list stops showing them.
  const peek = useCallback((copies: readonly string[] | null) => tools?.apartPeek(copies), [tools]);
  useEffect(() => peek(null), [own, peek]);
  const onSplit = useCallback((id: string, n: number) => change((c) => split(c, id, n, `${id}/${n}`)), [change]);
  const onRename = useCallback((id: string, title: string) => change((c) => rename(c, id, title)), [change]);
  const onJoin = useCallback((id: string) => change((c) => join(c, id)), [change]);
  const onFold = useCallback((id: string) => setOpen((o) => (o === id ? null : id)), []);
  // Later: the step built after it goes before it.
  const groups = own.groups;
  return (
    <aside className="flex max-h-[38%] min-h-0 w-full shrink-0 flex-col border-t border-line md:max-h-none md:w-80 md:border-t-0 md:border-l">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        {sub ? (
          <button className="btn h-9 min-w-0 px-3 text-sm" onClick={() => enter(null)}>
            <span>←</span> <span translate="no" className="truncate">{sub.sub!.name}</span>
          </button>
        ) : (
          <h3 className="text-sm font-semibold">Steps, as they are built</h3>
        )}
        <span className="flex-1" />
        {!sub && steps.length > 0 && (
          <button className="press min-h-9 rounded-md px-2 text-sm text-muted hover:text-fg" onClick={onStartOver}>
            Start over
          </button>
        )}
      </div>
      <ol className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {!steps.length && <li className="rounded-lg border border-dashed border-line p-4 text-center text-sm text-muted">What you take off shows here. The last thing off is the first step.</li>}
        {steps.length > 0 && left.size > 0 && (
          <li className="rounded-lg border border-dashed border-line px-3 py-2 text-sm text-muted tabular-nums">{left.size === 1 ? "1 part still on" : `${left.size} parts still on`}</li>
        )}
        {steps.map((g, i) => (
          <Card
            key={g.id}
            group={g}
            n={first + i}
            now={!own.fresh && i === 0}
            open={open === g.id}
            nameOf={nameOf}
            lang={lang}
            joins={canJoin(own, g.id)}
            later={i < steps.length - 1 ? groups[groups.length - 2 - i].id : null}
            canUp={i > 0}
            onFold={onFold}
            onPeek={peek}
            onRename={onRename}
            onJoin={onJoin}
            onSplit={onSplit}
            onSwap={reorder}
            onEnter={enter}
          />
        ))}
      </ol>
      <div className="space-y-2 border-t border-line p-3">
        <Checkbox checked={apart.alone} onChange={apart.setAlone}>
          <span>Each part its own step</span>
        </Checkbox>
        {sub ? (
          <button className="btn-primary h-11 w-full justify-center" onClick={() => enter(null)}>
            Back to the whole system
          </button>
        ) : (
          <button className="btn-primary h-11 w-full justify-center" disabled={!canSave || saving} onClick={onSave}>
            {saving ? "Saving…" : "Save the steps"}
          </button>
        )}
      </div>
    </aside>
  );
}

// Groups are kept in the order they came off: the step built before this one is the next in that list, so
// "earlier" swaps this one with it, and "later" is the same swap asked by the step built after it.
const Card = memo(function Card({ group: g, n, now, open, nameOf, lang, joins, later, canUp, onFold, onPeek, onRename, onJoin, onSplit, onSwap, onEnter }: { group: Group; n: number; now: boolean; open: boolean; nameOf: (c: string) => string; lang: Lang; joins: boolean; later: string | null; canUp: boolean; onFold: (id: string) => void; onPeek: (copies: readonly string[] | null) => void; onRename: (id: string, title: string) => void; onJoin: (id: string) => void; onSplit: (id: string, n: number) => void; onSwap: (id: string) => void; onEnter: (id: string) => void }) {
  const copies = copiesOfGroup(g);
  const title = g.sub?.name ?? g.title ?? titleOf(copies, nameOf, lang);
  const [typed, setTyped] = useState<string | null>(null);
  const done = () => {
    if (typed !== null && typed.trim() !== title) onRename(g.id, typed);
    setTyped(null);
  };
  const by = [...new Set(g.takes.flatMap((t) => t.by.map((c) => shortName(nameOf(c), lang))))];
  const small = "btn h-9 px-2.5 text-xs";
  return (
    <li className={`animate-pop rounded-lg border bg-surface text-sm ${now ? "border-accent" : "border-line"}`} onPointerEnter={(e) => e.pointerType === "mouse" && onPeek(copies)} onPointerLeave={() => onPeek(null)}>
      <button className="press flex w-full items-start gap-2 px-3 py-2 text-left pointer-coarse:min-h-11" aria-expanded={open} onClick={() => onFold(g.id)}>
        <span className="mt-px min-w-6 rounded bg-raised px-1 text-center text-xs font-semibold tabular-nums">{n}</span>
        <span className="min-w-0 flex-1">
          <span translate="no" className={`block font-medium ${open ? "break-words" : "line-clamp-2"}`}>{title}</span>
          <span className="flex flex-wrap gap-x-2 text-xs text-muted tabular-nums">
            {g.sub && <span className="text-accent">Sub-assembly</span>}
            <span>{copies.length === 1 ? "1 part" : `${copies.length} parts`}</span>
            {g.sub && g.sub.column.groups.length > 0 && <span>{g.sub.column.groups.length === 1 ? "1 step inside" : `${g.sub.column.groups.length} steps inside`}</span>}
          </span>
          {by.length > 0 && (
            <span className="block text-xs text-amber-600">
              <span translate="no">{by.join(", ")}</span> <span>{by.length === 1 ? "was in the way" : "were in the way"}</span>
            </span>
          )}
        </span>
        <span className="text-muted">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-line px-3 py-2">
          {typed !== null ? (
            <input translate="no" className="input h-10 w-full" autoFocus value={typed} maxLength={g.sub ? 80 : 200} aria-label="Step's title" onChange={(e) => setTyped(e.target.value)} onBlur={done} onKeyDown={(e) => {
              if (e.key === "Enter") done();
              if (e.key === "Escape") {
                e.preventDefault();
                setTyped(null);
              }
            }} />
          ) : null}
          {!g.sub && g.takes.length > 1 && (
            // In building order too: the last one off on top. A cut keeps what came off first in this step.
            <ul className="text-xs">
              {[...g.takes].reverse().map((t, i, all) => (
                <li key={t.id} onPointerEnter={(e) => e.pointerType === "mouse" && onPeek(copiesOfTake(t))} onPointerLeave={() => onPeek(copies)}>
                  <p translate="no" className="py-1 text-fg-2">{titleOf(copiesOfTake(t), nameOf, lang)}</p>
                  {i < all.length - 1 && (
                    <button className="press group flex h-6 w-full items-center gap-2 text-subtle hover:text-accent pointer-coarse:h-9" onClick={() => onSplit(g.id, all.length - 1 - i)}>
                      <span className="h-px flex-1 bg-line group-hover:bg-accent" />
                      <span>Split here</span>
                      <span className="h-px flex-1 bg-line group-hover:bg-accent" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-1.5">
            {g.sub && (
              <button className="btn-primary h-9 px-2.5 text-xs" onClick={() => onEnter(g.id)}>
                Take it apart
              </button>
            )}
            <button className={small} onClick={() => setTyped(title)}>
              <Icon name="pencil" className="h-3.5 w-3.5" /> Rename
            </button>
            {joins && (
              <button className={small} onClick={() => onJoin(g.id)}>
                Join with the step before
              </button>
            )}
            {canUp && (
              <button className={small} onClick={() => onSwap(g.id)}>
                ↑ <span>Earlier</span>
              </button>
            )}
            {later && (
              <button className={small} onClick={() => onSwap(later)}>
                ↓ <span>Later</span>
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  );
});
