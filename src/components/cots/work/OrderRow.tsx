"use client";

import { useState } from "react";
import { PopupMenu, type MenuItem } from "@/components/ui/PopupMenu";
import { Checkbox } from "@/components/ui/Checkbox";
import { Icon } from "@/components/ui/Icon";
import { siteOf } from "@/lib/cots";
import { rowAmount, rowCost, type Row } from "@/lib/orders/rows";
import { dimPicture, orderPicture } from "../CotsCard";
import { formatPrice, useCurrency } from "../currency";
import type { AmountProps } from "../OrderAmount";

// One thing being bought: its picture and name (a tap opens it), who needs it, how many and what
// that costs. `flat`: a row inside a store's card, not a card of its own.
export function OrderRow({
  row,
  name,
  onOpen,
  amount,
  ordered,
  count,
  check,
  menu,
  flat = false,
  dim = false,
  showLink = false,
  action,
  children,
}: {
  row: Row;
  name: string;
  onOpen: () => void;
  amount?: AmountProps;
  ordered?: number; // a fixed count (On the way, Put away)
  count?: number; // how many, in the small line, where the row has a button instead
  check?: { on: boolean; set: () => void };
  menu?: MenuItem[];
  flat?: boolean;
  dim?: boolean;
  showLink?: boolean; // the product page's link beside the row (else in its menu)
  action?: React.ReactNode; // the row's one button
  children?: React.ReactNode;
}) {
  const currency = useCurrency();
  const p = row.part;
  const picture = orderPicture(p);
  const link = p.cotsLinks?.[0];
  const cost = rowCost(row);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const items: MenuItem[] = [...(link && !showLink ? [{ label: `Open on ${siteOf(link)}`, run: () => void window.open(link.url, "_blank", "noopener") }] : []), ...(menu ?? [])];
  const forWhom = p.restock ? "For the shelf" : p.systemName || p.robotName;
  return (
    <li className={`${flat ? "px-3 py-2.5" : "rounded-2xl border border-line-strong bg-surface p-3"} ${dim ? "opacity-55" : ""}`}>
      <div className="flex items-center gap-3">
        {check && (
          <span className="-mr-5">
            <Checkbox checked={check.on} onChange={check.set} label={`Buy ${name} now`} />
          </span>
        )}
        <button type="button" onClick={onOpen} className="press flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className="thumb-well thumb-cots flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl">
            {picture ? (
              // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
              <img src={picture} alt="" loading="lazy" className={`h-full w-full object-contain p-1 ${dimPicture(p) ? "opacity-60" : ""}`} />
            ) : (
              <Icon name="box" className="h-5 w-5 text-slate-400" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span translate="no" dir="auto" className="line-clamp-2 text-base leading-snug font-bold">
              {name}
            </span>
            <span className="block truncate text-sm text-muted">
              {count !== undefined && <span className="font-mono font-bold text-fg tabular-nums">{`×${count} `}</span>}
              <span translate={p.restock ? undefined : "no"}>{forWhom}</span>
              {cost !== null && rowAmount(row) > 0 && <span className="font-mono tabular-nums">{`${forWhom ? " · " : ""}${formatPrice(cost, currency)}`}</span>}
            </span>
            {p.cotsSentBack && <span className="block truncate text-sm font-semibold text-rose-700 dark:text-rose-300">{`Sent back: ${p.cotsSentBack}`}</span>}
            {p.note && (
              <span translate="no" dir="auto" className="line-clamp-2 text-sm text-fg-2">
                {p.note}
              </span>
            )}
          </span>
        </button>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {amount && <Amount {...amount} name={name} />}
          {ordered !== undefined && <span className="font-mono text-lg font-bold tabular-nums">{`×${ordered}`}</span>}
        </span>
        {link && showLink && (
          <a href={link.url} target="_blank" rel="noreferrer" title={`Open on ${siteOf(link)}`} aria-label={`Open ${name} on ${siteOf(link)}`} className="press -mx-1 flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-accent dark:text-sky-300">
            <Icon name="link" className="h-5 w-5" />
          </a>
        )}
        {action}
        {!!items.length && (
          <button type="button" onClick={(e) => setAt({ x: e.clientX, y: e.clientY })} aria-label={`More for ${name}`} aria-haspopup="menu" className="press -mr-2 flex h-11 w-8 shrink-0 items-center justify-center rounded-full text-muted">
            <Icon name="more" className="h-5 w-5" />
          </button>
        )}
      </div>
      {children && <div className="mt-2 flex flex-wrap justify-end gap-2 empty:hidden">{children}</div>}
      {at && <PopupMenu x={at.x} y={at.y} label={`More for ${name}`} groups={[items]} onClose={() => setAt(null)} />}
    </li>
  );
}

// How many to buy: a plain number to tap and type over. Emptied, it goes back to the worked-out
// amount (what's needed less what the shelf has).
function Amount({ value, typed, onChange, name }: AmountProps & { name: string }) {
  const [text, setText] = useState<string | null>(null);
  if (!onChange) return <span className="font-mono text-lg font-bold tabular-nums">{`×${value}`}</span>;
  const done = () => {
    if (text === null) return;
    setText(null);
    if (text === "") return typed && onChange(null);
    const n = Math.min(100000, Math.round(Number(text)));
    if (Number.isFinite(n) && n !== value) onChange(n);
  };
  return (
    <input
      value={text ?? String(value)}
      onChange={(e) => setText(e.target.value.replace(/[^\d]/g, ""))}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setText(null);
      }}
      inputMode="numeric"
      aria-label={`How many of ${name} to buy`}
      title={typed ? "Typed by a member. Empty it to go back to the worked-out amount" : "What's needed less what the shelf has. Type to change it"}
      className="input h-11 w-14 px-1 text-center font-mono text-lg font-bold tabular-nums"
    />
  );
}
