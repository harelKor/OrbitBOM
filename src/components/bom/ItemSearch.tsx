"use client";

import { useId, useMemo, useState } from "react";
import { useMaterials } from "@/components/shell/MaterialColors";
import { Icon } from "@/components/ui/Icon";
import { searchRank } from "@/lib/inventory/searchWords";

export type PickedItem = { id: string; name: string; stock: string };
const SHOWN = 8;

// Add Manual Part's name box (Harel, 2026-12-27): typing also searches the inventory, in Hebrew and
// English shop words, and a picked item becomes the part. A name nothing matches, or none picked, is
// a part of its own as before. Raw stock isn't offered: a part is made from it (the Material box).
export function ItemSearch({ picked, onPick }: { picked: PickedItem | null; onPick: (item: PickedItem | null) => void }) {
  const groups = useMaterials();
  const [text, setText] = useState("");
  const [at, setAt] = useState(-1); // the row the arrow keys are on
  const list = useId();
  const items = useMemo(() => groups.filter((g) => !g.raw).flatMap((g) => g.items.map((i) => ({ ...i, category: g.label }))), [groups]);
  const hits = useMemo(() => {
    if (picked || text.trim().length < 2) return [];
    return items
      .map((i) => ({ i, rank: Math.max(searchRank(i.label, text) * 2, searchRank(`${i.label} ${i.category}`, text)) }))
      .filter((h) => h.rank > 0)
      .sort((a, b) => b.rank - a.rank)
      .slice(0, SHOWN)
      .map((h) => h.i);
  }, [items, picked, text]);
  const pick = (i: (typeof items)[number]) => {
    setText(i.name);
    setAt(-1);
    onPick({ id: i.id, name: i.name, stock: i.stock });
  };

  return (
    <div>
      <div className="relative">
        <input
          name="name"
          required
          autoComplete="off"
          role="combobox"
          aria-expanded={hits.length > 0}
          aria-controls={list}
          aria-activedescendant={at >= 0 && at < hits.length ? `${list}-${at}` : undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setAt(-1);
            if (picked) onPick(null);
          }}
          onKeyDown={(e) => {
            if (!hits.length) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setAt((n) => (e.key === "ArrowDown" ? Math.min(n + 1, hits.length - 1) : Math.max(n - 1, -1)));
            } else if (e.key === "Enter" && hits[at]) {
              e.preventDefault();
              pick(hits[at]);
            }
          }}
          placeholder="Part name, or search the inventory *"
          aria-label="Part name, or search the inventory"
          className={`input ${picked ? "pr-10 font-semibold" : ""}`}
        />
        {picked && (
          <button
            type="button"
            onClick={() => {
              setText("");
              onPick(null);
            }}
            className="press absolute inset-y-0 right-0 flex w-10 items-center justify-center text-subtle hover:text-fg"
            aria-label="Pick another item"
          >
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <input type="hidden" name="itemId" value={picked?.id ?? ""} />
      {hits.length > 0 && (
        <ul id={list} role="listbox" aria-label="Inventory items" className="mt-1.5 max-h-60 overflow-y-auto rounded-lg border border-line p-1 text-sm">
          {hits.map((i, n) => (
            <li
              key={i.id}
              id={`${list}-${n}`}
              role="option"
              aria-selected={n === at}
              onClick={() => pick(i)}
              className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 hover:bg-raised ${n === at ? "bg-raised" : ""}`}
            >
              <Icon name="box" className="h-3.5 w-3.5 shrink-0 text-subtle" />
              <span translate="no" dir="auto" className="min-w-0 flex-1 break-words text-fg">
                {i.label}
              </span>
              <span translate="no" className="hidden shrink-0 text-xs text-subtle sm:inline">{i.category}</span>
              <span className="shrink-0 rounded-full bg-raised px-1.5 font-mono text-[0.6875rem] leading-5 text-subtle tabular-nums" title="In stock">
                {i.stock}
              </span>
            </li>
          ))}
        </ul>
      )}
      {picked && (
        <p className="mt-1.5 text-xs text-muted">
          <span>Bought part from the inventory</span>
          {" · "}
          <span className="tabular-nums">{`${picked.stock} on the shelf`}</span>
        </p>
      )}
    </div>
  );
}
