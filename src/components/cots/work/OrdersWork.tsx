"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useOptimistic, useState, useTransition } from "react";
import { receiveOrder, updateCotsParts, type ReceivedPlace } from "@/app/(app)/cots/actions";
import { BomProvider } from "@/components/bom/BomContext";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import type { CardPart } from "@/components/bom/types";
import { useInventoryPopup } from "@/components/inventory/InventoryPopup";
import { useMaterials } from "@/components/shell/MaterialColors";
import { useMode } from "@/components/shell/ModeContext";
import { statusDenied } from "@/components/shell/mode";
import { pushQuery } from "@/components/ui/CategoryBoxes";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { Nothing, Steps } from "@/components/ui/Steps";
import { toast } from "@/components/ui/Toaster";
import { COTS_IN_ROUTE, COTS_IN_STOCK, COTS_ORDERED, COTS_RELEASED } from "@/config/cots";
import { copyListText, orderTitle, spreadCotsChanges, stockSize, withStockSize } from "@/lib/cots";
import { cartKind } from "@/lib/cotsCart";
import type { CotsCart } from "@/lib/data/cotsCarts";
import { ORDER_STEPS, groupsOf, needsItem, onShelfAlready, rowAmount, rowCost, rowsOf, stepOf, vendorOf, type OrderGroup, type OrderStep, type Row } from "@/lib/orders/rows";
import { planPartUpdate, type PartChanges } from "@/lib/parts/changes";
import type { ReceiveLine } from "@/lib/parts/receive";
import { safeAction } from "@/lib/safeAction";
import { orderStatus } from "@/lib/status";
import { formatPrice, setCurrency, useCurrency } from "../currency";
import { OrderRow } from "./OrderRow";
import { BoughtWindow, PutHereWindow, ReceiveWindow, SendBackWindow, useDayOf } from "./windows";

// The Orders page (plan/orders-work.md): buying as four steps, each with one thing to do. New (CAD
// released it: do we buy it?), To buy (by store, with its cart filled for you), On the way (count
// what came) and Put away. Merging, renaming, tables and the drag between lists stay on the full
// lists (Released, Order List), linked under the steps.

type Edit = { id: string; changes: PartChanges };
const NAMES: Record<OrderStep, string> = { new: "New", buy: "To buy", way: "On the way", away: "Put away" };

export function OrdersWork({ parts, carts, usual }: { parts: CardPart[]; carts: CotsCart[]; usual: Record<string, number> }) {
  const { mode } = useMode();
  const canBuy = !statusDenied(mode, COTS_ORDERED, { cots: true });
  const [optimistic, addOptimistic] = useOptimistic(parts, (state, edits: Edit[]) =>
    state.map((p) => {
      const e = edits.find((x) => x.id === p.id);
      return e ? { ...p, ...planPartUpdate(p, e.changes, "ui").set } : p;
    }),
  );
  const [busy, startTransition] = useTransition();
  const save = (rows: Row[], changes: PartChanges, done?: string) => {
    const edits = rows.flatMap((r) => (r.members.length === 1 ? [{ id: r.members[0].id, changes }] : spreadCotsChanges(r.members, changes)));
    if (!edits.length) return;
    startTransition(async () => {
      addOptimistic(edits);
      const r = await safeAction(() => updateCotsParts(edits));
      if (r.error) toast(r.error, true);
      else if (done) toast(done);
    });
  };
  // Typed on a line of several parts, the first takes it all and the others none, so the sum is it.
  const setAmount = (row: Row, n: number | null) => {
    const edits = row.members.map((m, i) => ({ id: m.id, changes: { orderQty: n === null ? null : i === 0 ? n : 0 } }));
    startTransition(async () => {
      addOptimistic(edits);
      const r = await safeAction(() => updateCotsParts(edits));
      if (r.error) toast(r.error, true);
    });
  };

  const at = useMemo(() => {
    const by: Record<OrderStep, CardPart[]> = { new: [], buy: [], way: [], away: [] };
    for (const p of optimistic) {
      const s = stepOf(p);
      if (s) by[s].push(p);
    }
    return by;
  }, [optimistic]);
  const counts = { new: rowsOf(at.new).length, buy: rowsOf(at.buy).length, way: rowsOf(at.way).length, away: rowsOf(at.away).length };
  const query = useSearchParams();
  const asked = query.get("step");
  // Opens on the first step with something in it.
  const step: OrderStep = (ORDER_STEPS as readonly string[]).includes(asked ?? "") ? (asked as OrderStep) : (ORDER_STEPS.find((s) => counts[s]) ?? "new");

  // A name with its stock size ("10 mm Aluminum plate · 900×500"), as the full lists show it.
  const materials = useMaterials();
  const itemById = useMemo(() => new Map(materials.flatMap((g) => g.items.map((i) => [i.id, { name: i.name, category: g.id, specs: i.specs }] as const))), [materials]);
  const nameOf = (row: Row) => withStockSize(orderTitle(row.part), stockSize(itemById.get(row.part.shelf?.itemId ?? row.part.inventoryItemId ?? "")));

  const { openItem } = useInventoryPopup();
  const openRow = (row: Row) => {
    const p = row.part;
    const itemId = p.shelf?.itemId ?? (p.classification === "cots" ? p.inventoryItemId : null);
    if (!itemId) return void openPartWindow(row.members[0].id);
    openItem(itemId, undefined, {
      cotsOrder: {
        info: { quantity: rowAmount(row), status: orderStatus(p), links: p.cotsLinks ?? [], unitPrice: p.unitPrice, sentBack: p.cotsSentBack ?? null, deliveryDate: p.cotsDeliveryDate ?? null, grouped: row.members.length > 1 },
        save: (changes) => save([row], changes),
      },
    });
  };

  const [backing, setBacking] = useState<Row | null>(null); // Send back, with a reason
  const [bought, setBought] = useState<{ name: string; rows: Row[]; due: string | null } | null>(null);
  const [counting, setCounting] = useState<{ name: string; rows: Row[] } | null>(null);
  const [put, setPut] = useState<ReceivedPlace[] | null>(null);
  const receive = (lines: ReceiveLine[]) =>
    startTransition(async () => {
      const r = await safeAction(() => receiveOrder(lines));
      if (r.error) return toast(r.error, true);
      setCounting(null);
      if (r.places?.length) setPut(r.places);
      else toast("Saved.");
    });

  const rowProps = (row: Row) => ({ row, name: nameOf(row), onOpen: () => openRow(row) });
  const amount = (row: Row) => ({ value: rowAmount(row), typed: row.members.some((m) => m.orderQty != null), onChange: canBuy ? (n: number | null) => setAmount(row, n) : undefined });

  return (
    <BomProvider value={BOM}>
      <div className="space-y-5">
        <div className="flex items-end justify-between gap-3">
          <h1 className="display text-3xl text-accent">Orders</h1>
          <CurrencyButton />
        </div>
        <Steps fit label="Steps of an order" steps={ORDER_STEPS.map((s) => ({ id: s, name: NAMES[s], n: counts[s] }))} value={step} onPick={(s) => pushQuery({ step: s })} />

        {step === "new" && <NewStep rows={rowsOf(at.new)} canBuy={canBuy} busy={busy} rowProps={rowProps} save={save} />}
        {step === "buy" && (
          <BuyStep parts={at.buy} carts={carts} canBuy={canBuy} rowProps={rowProps} amount={amount} nameOf={nameOf} save={save} onBack={setBacking} onBought={(g, rows) => setBought({ name: g.name, rows, due: null })} />
        )}
        {step === "way" && (
          <WayStep groups={groupsOf(at.way, carts, true)} canBuy={canBuy} rowProps={rowProps} onDate={(g) => setBought({ name: g.name, rows: g.rows, due: g.due })} onHere={(g) => setCounting({ name: g.name, rows: g.rows })} />
        )}
        {step === "away" && <WayStep arrived groups={groupsOf(at.away, carts, true)} canBuy={canBuy} rowProps={rowProps} onHere={(g) => setCounting({ name: g.name, rows: g.rows })} />}

        <nav aria-label="Full lists" className="flex flex-wrap gap-2 border-t border-line pt-4">
          {LISTS.map((l) => (
            <Link key={l.href} href={l.href} className="btn">
              <Icon name={l.icon} />
              {l.name}
            </Link>
          ))}
        </nav>
      </div>

      {backing && (
        <SendBackWindow
          name={nameOf(backing)}
          onClose={() => setBacking(null)}
          onSend={(why) => {
            save([backing], { status: COTS_RELEASED, cotsSentBack: why }, "Sent back to New.");
            setBacking(null);
          }}
        />
      )}
      {bought && (
        <BoughtWindow
          name={bought.name}
          rows={bought.rows}
          due={bought.due}
          usual={usual[vendorOf(bought.rows[0].part)]}
          moving={bought.rows.some((r) => orderStatus(r.part) !== COTS_IN_ROUTE)}
          onClose={() => setBought(null)}
          onSave={(due) => {
            save(bought.rows, { status: COTS_IN_ROUTE, cotsDeliveryDate: due });
            setBought(null);
          }}
        />
      )}
      {counting && <ReceiveWindow name={counting.name} rows={counting.rows} nameOf={nameOf} busy={busy} onClose={() => setCounting(null)} onSave={receive} />}
      {put && <PutHereWindow places={put} onClose={() => setPut(null)} />}
    </BomProvider>
  );
}

const BOM = { inventory: [], isAdmin: false };
const LISTS = [
  { href: "/cots/released", name: "Released list", icon: "list" },
  { href: "/cots/order-list", name: "Order List", icon: "cart" },
  { href: "/cots/history", name: "Order History", icon: "clock" },
] as const;

type RowOf = (row: Row) => { row: Row; name: string; onOpen: () => void };
type AmountOf = (row: Row) => React.ComponentProps<typeof OrderRow>["amount"];
type Save = (rows: Row[], changes: PartChanges, done?: string) => void;

// CAD released these. What the shelf already has is taken from it, the rest joins the buying list.
function NewStep({ rows, canBuy, busy, rowProps, save }: { rows: Row[]; canBuy: boolean; busy: boolean; rowProps: RowOf; save: Save }) {
  const unlinked = rows.filter(needsItem);
  const covered = rows.filter((r) => !needsItem(r) && onShelfAlready(r));
  const buy = rows.filter((r) => !unlinked.includes(r) && !covered.includes(r));
  if (!rows.length) return <Nothing>Nothing new. Bought parts show here when CAD releases them.</Nothing>;
  const add = (list: Row[]) => save(list, { status: COTS_ORDERED, cotsSentBack: null }, list.length === 1 ? undefined : `${list.length} added to To buy.`);
  return (
    <div className="space-y-6">
      <Section
        title="Buy these?"
        rows={buy}
        action={
          canBuy && buy.length > 1 ? (
            <button type="button" disabled={busy} onClick={() => add(buy)} className="btn-primary min-h-11 px-4 text-base">
              Buy all {buy.length}
            </button>
          ) : null
        }
      >
        {(row) => (
          <OrderRow
            key={row.key}
            {...rowProps(row)}
            count={rowAmount(row)}
            action={
              canBuy && (
                <button type="button" onClick={() => add([row])} className="btn-primary min-h-11 px-4 text-base">
                  Buy
                </button>
              )
            }
          />
        )}
      </Section>
      <Covered rows={covered} canBuy={canBuy} rowProps={rowProps} save={save} onBuy={(row) => add([row])} />
      <Section title="Not in Inventory yet" note="Link each one to its Inventory item first, so what arrives has a shelf to go on." rows={unlinked}>
        {(row) => {
          const s = row.part.shelfSuggestion;
          return (
            <OrderRow key={row.key} {...rowProps(row)}>
              {canBuy && s && (
                <button type="button" onClick={() => save([row], { inventoryItemId: s.itemId })} className="btn min-h-11 max-w-full text-base">
                  <Icon name="link" />
                  <span className="truncate">
                    Link to <span translate="no">{s.itemName}</span>
                  </span>
                </button>
              )}
              <button type="button" onClick={rowProps(row).onOpen} className="btn min-h-11 text-base">
                Open part
              </button>
            </OrderRow>
          );
        }}
      </Section>
    </div>
  );
}

// What the shelf already has all of: use it, no order needed.
function Covered({ rows, canBuy, rowProps, save, onBuy }: { rows: Row[]; canBuy: boolean; rowProps: RowOf; save: Save; onBuy?: (row: Row) => void }) {
  const use = (list: Row[]) => save(list, { status: COTS_IN_STOCK, fromShelfPrompt: true }, list.length === 1 ? undefined : `${list.length} taken from the shelf.`);
  return (
    <Section
      title="Already on the shelf"
      note="The shelf has all of these."
      rows={rows}
      action={
        canBuy && rows.length > 1 ? (
          <button type="button" onClick={() => use(rows)} className="btn min-h-11 px-4 text-base">
            Use all {rows.length}
          </button>
        ) : null
      }
    >
      {(row) => (
        <OrderRow
          key={row.key}
          {...rowProps(row)}
          count={row.part.quantity}
          menu={canBuy && onBuy ? [{ label: "Buy anyway", run: () => onBuy(row) }] : undefined}
          action={
            canBuy && (
              <button type="button" onClick={() => use([row])} className="press inline-flex min-h-11 items-center gap-1.5 rounded-md bg-emerald-700 px-3 text-base font-semibold whitespace-nowrap text-white active:scale-[0.98]">
                <CheckIcon className="h-4 w-4" />
                Use it
              </button>
            )
          }
        />
      )}
    </Section>
  );
}

// By store: tick what you're buying now, have the store's cart filled, and say when it's bought.
function BuyStep({
  parts,
  carts,
  canBuy,
  rowProps,
  amount,
  nameOf,
  save,
  onBack,
  onBought,
}: {
  parts: CardPart[];
  carts: CotsCart[];
  canBuy: boolean;
  rowProps: RowOf;
  amount: AmountOf;
  nameOf: (row: Row) => string;
  save: Save;
  onBack: (row: Row) => void;
  onBought: (g: OrderGroup, rows: Row[]) => void;
}) {
  const [left, setLeft] = useState<Set<string>>(() => new Set()); // unticked: not in this order
  const currency = useCurrency();
  // Bought or counted meanwhile: the shelf has enough now, so they don't belong in a cart.
  const covered = rowsOf(parts).filter(onShelfAlready);
  const has = new Set(covered.flatMap((r) => r.members.map((m) => m.id)));
  const groups = groupsOf(parts.filter((p) => !has.has(p.id)), carts, false);
  if (!parts.length) return <Nothing>Nothing to buy. Add parts from New.</Nothing>;
  return (
    <div className="space-y-6">
    <Covered rows={covered} canBuy={canBuy} rowProps={rowProps} save={save} />
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
      {groups.map((g) => {
        const picked = g.rows.filter((r) => !left.has(r.key));
        const priced = picked.map(rowCost);
        const total = priced.reduce<number>((n, c) => n + (c ?? 0), 0);
        const unpriced = priced.filter((c) => c === null).length;
        const ids = picked.flatMap((r) => r.members.filter((m) => cartKind(m.cotsLinks?.[0]?.url)).map((m) => m.id));
        const fillable = ids.length > 0;
        const copy = async () => {
          const text = copyListText(
            g.name,
            picked.map((r) => ({ name: nameOf(r), amount: Math.max(rowAmount(r), 1) })),
          );
          try {
            await navigator.clipboard.writeText(text);
            toast("Copied: paste the list into WhatsApp or an email");
          } catch {
            toast("This browser didn't let the list be copied.", true);
          }
        };
        return (
          <section key={g.key} className="overflow-hidden rounded-2xl border border-line-strong bg-surface">
            <header className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-3">
              <h2 translate={g.vendor ? "no" : undefined} className="min-w-0 text-lg font-bold break-words">
                {g.name}
              </h2>
              <p className="shrink-0 text-right">
                <span className="font-mono text-lg font-bold tabular-nums">{formatPrice(total, currency)}</span>
                {unpriced > 0 && <span className="block text-xs text-muted">{`+ ${unpriced} with no price`}</span>}
              </p>
            </header>
            <ul className="divide-y divide-line">
              {g.rows.map((row) => {
                const on = !left.has(row.key);
                return (
                  <OrderRow
                    key={row.key}
                    {...rowProps(row)}
                    flat
                    dim={!on}
                    showLink={!fillable}
                    amount={amount(row)}
                    check={canBuy ? { on, set: () => setLeft((s) => { const next = new Set(s); if (!next.delete(row.key)) next.add(row.key); return next; }) } : undefined}
                    menu={
                      canBuy
                        ? [
                            { label: "Send back to New…", run: () => onBack(row) },
                          ]
                        : undefined
                    }
                  />
                );
              })}
            </ul>
            {canBuy && (
              <footer className="flex flex-wrap gap-2 border-t border-line p-3">
                {fillable ? (
                  <a
                    href={`/api/cots/fill?vendor=${encodeURIComponent(g.name)}&ids=${ids.join(",")}`}
                    target="_blank"
                    rel="noreferrer"
                    className="press inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 text-base font-bold whitespace-nowrap text-slate-950 hover:bg-amber-300 active:scale-[0.98]"
                  >
                    <Icon name="cart" className="h-5 w-5" />
                    Fill the cart
                  </a>
                ) : (
                  <button type="button" onClick={copy} disabled={!picked.length} className="press inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-line-strong px-4 text-base font-bold whitespace-nowrap disabled:opacity-50">
                    <Icon name="note" className="h-5 w-5" />
                    Copy the list
                  </button>
                )}
                <button type="button" disabled={!picked.length} onClick={() => onBought(g, picked)} className="btn-primary min-h-12 flex-1 justify-center rounded-xl px-4 text-base font-bold whitespace-nowrap">
                  {picked.length === g.rows.length ? "I bought these" : `I bought these ${picked.length}`}
                </button>
              </footer>
            )}
          </section>
        );
      })}
    </div>
    </div>
  );
}

// Bought, by delivery: the late ones first in red. "It's here" counts the box in.
function WayStep({ groups, canBuy, rowProps, onDate, onHere, arrived = false }: { groups: OrderGroup[]; canBuy: boolean; rowProps: RowOf; onDate?: (g: OrderGroup) => void; onHere: (g: OrderGroup) => void; arrived?: boolean }) {
  if (!groups.length) return <Nothing>{arrived ? "Nothing is waiting to be put away." : "Nothing is on the way."}</Nothing>;
  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
      {groups.map((g) => (
        <section key={g.key} className="overflow-hidden rounded-2xl border border-line-strong bg-surface">
          <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-3">
            <h2 translate={g.vendor ? "no" : undefined} className="min-w-0 text-lg font-bold break-words">
              {g.name}
            </h2>
            {onDate && <Due due={g.due} onEdit={canBuy ? () => onDate(g) : undefined} />}
          </header>
          <ul className="divide-y divide-line">
            {g.rows.map((row) => (
              <OrderRow key={row.key} {...rowProps(row)} flat ordered={rowAmount(row)} />
            ))}
          </ul>
          {canBuy && (
            <footer className="border-t border-line p-3">
              <button type="button" onClick={() => onHere(g)} className="btn-primary min-h-12 w-full justify-center rounded-xl text-base font-bold">
                {arrived ? "Count it in" : "It's here"}
              </button>
            </footer>
          )}
        </section>
      ))}
    </div>
  );
}

function Due({ due, onEdit }: { due: string | null; onEdit?: () => void }) {
  const day = useDayOf(due);
  const text = !due ? "No delivery date" : day.late ? `Late: was due ${day.text}` : `Due ${day.text}`;
  const cls = `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold ${day.late ? "border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300" : "border-line-strong text-fg-2"}`;
  return onEdit ? (
    <button type="button" onClick={onEdit} title="Change the delivery date" className={`press ${cls}`}>
      <Icon name="truck" />
      {text}
    </button>
  ) : (
    <span className={cls}>
      <Icon name="truck" />
      {text}
    </span>
  );
}

function Section({ title, note, rows, action, children }: { title: string; note?: string; rows: Row[]; action?: React.ReactNode; children: (row: Row) => React.ReactNode }) {
  if (!rows.length) return null;
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-bold">
            {title} <span className="font-mono font-semibold text-muted tabular-nums">{rows.length}</span>
          </h2>
          {note && <p className="text-sm text-muted">{note}</p>}
        </div>
        {action}
      </div>
      <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">{rows.map(children)}</ul>
    </section>
  );
}

function CurrencyButton() {
  const currency = useCurrency();
  return (
    <button type="button" onClick={() => setCurrency(currency === "usd" ? "ils" : "usd")} className="btn" aria-label={currency === "usd" ? "Show in shekels" : "Show in dollars"}>
      {currency === "usd" ? "Prices in $" : "Prices in ₪"}
    </button>
  );
}
