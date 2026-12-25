"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useOptimistic, useState, useTransition } from "react";
import { adjustStock, orderItems, saveCounts } from "@/app/(app)/inventory/actions";
import { InventoryView } from "@/components/inventory/InventoryView";
import type { LendingSummary } from "@/components/inventory/lending/LendingBox";
import { useCan } from "@/components/shell/ModeContext";
import { pushQuery } from "@/components/ui/CategoryBoxes";
import { Steps } from "@/components/ui/Steps";
import { toast } from "@/components/ui/Toaster";
import { useSame } from "@/components/ui/useSame";
import { useStoredChoice } from "@/components/ui/useStoredChoice";
import type { RecentAction } from "@/lib/data/actions";
import { variantConds } from "@/lib/inventory/variants";
import { countItem, stepItem } from "@/lib/inventory/variantStock";
import { lowItems } from "@/lib/inventory/work";
import { safeAction } from "@/lib/safeAction";
import type { Item, Lookups } from "../types";
import { CountStep } from "./CountStep";
import { FindStep } from "./FindStep";
import { LowStep } from "./LowStep";

// The Inventory page (plan/inventory-work.md): the shop's three jobs, one tab each. Find (where is
// it, take some, bring some back), Low (what's missing, sent to Orders) and Count (what's really in
// a drawer). All items is the page as it always was: cards, map, categories, adding and editing.
const TABS = ["find", "low", "count", "all"] as const;
type Tab = (typeof TABS)[number];
// Addresses the full page answers to (a group's boxes, a place, an item just added): old links work.
const FULL = ["group", "cat", "view", "loc", "added", "goto"];

export type Change = { id: string; delta: number; variantId?: string } | { counts: { id: string; amount?: number }[] };

export function InventoryHome({ items: sent, actions, lending, ...lookupsSent }: Lookups & { items: Item[]; actions: RecentAction[]; lending: LendingSummary }) {
  const items = useSame(sent);
  const lookups = useSame(lookupsSent);
  const work = useCan("work");
  const query = useSearchParams();
  const [stored, remember] = useStoredChoice<Tab>("orbit-inventory-tab", TABS, "find");
  const asked = query.get("tab");
  const tab: Tab = FULL.some((k) => query.has(k)) ? "all" : (TABS as readonly string[]).includes(asked ?? "") ? (asked as Tab) : stored;
  const [adding, setAdding] = useState(""); // what Find looked for and didn't have

  const conds = useMemo(() => variantConds(lookups.conditions), [lookups.conditions]);
  const [shown, addOptimistic] = useOptimistic(items, (state, c: Change) => {
    if ("counts" in c) {
      const by = new Map(c.counts.map((r) => [r.id, r]));
      return state.map((i) => (by.has(i.id) ? { ...i, ...(by.get(i.id)!.amount !== undefined && countItem(i, by.get(i.id)!.amount!, conds)), countedAt: new Date() } : i));
    }
    return state.map((i) => (i.id === c.id ? { ...i, ...stepItem(i, c.delta, undefined, c.variantId, conds) } : i));
  });
  const [busy, startTransition] = useTransition();
  const run = (change: Change | null, action: () => Promise<{ error?: string; message?: string }>) =>
    startTransition(async () => {
      if (change) addOptimistic(change);
      const r = await safeAction(action);
      if (r.error) toast(r.error, true);
      else if (r.message) toast(r.message);
    });
  const step = (id: string, delta: number, variantId?: string) => run({ id, delta, variantId }, () => adjustStock(id, delta, undefined, variantId));
  const saveCount = (counts: { id: string; amount?: number }[]) => run({ counts }, () => saveCounts(counts));

  const low = useMemo(() => lowItems(shown), [shown]);
  const pick = (t: Tab) => {
    remember(t);
    setAdding("");
    pushQuery({ tab: t, ...Object.fromEntries(FULL.map((k) => [k, null])), at: null });
  };

  return (
    <div className="space-y-5">
      <Steps
        fit
        label="Inventory"
        steps={[
          { id: "find", name: "Find" },
          { id: "low", name: "Missing", n: low.toOrder.length, alert: true },
          { id: "count", name: "Count" },
          { id: "all", name: "All items" },
        ]}
        value={tab}
        onPick={pick}
      />
      {tab === "find" && (
        <FindStep
          items={shown}
          lookups={lookups}
          actions={actions}
          work={work}
          step={step}
          onAdd={(text) => {
            setAdding(text);
            pushQuery({ tab: "all" });
          }}
        />
      )}
      {tab === "low" && <LowStep low={low} categories={lookups.categories} busy={busy} work={work} onOrder={(ids) => run(null, () => orderItems(ids))} />}
      {tab === "count" && <CountStep items={shown} lookups={lookups} work={work} busy={busy} save={saveCount} />}
      {tab === "all" && <InventoryView key={adding} items={items} {...lookups} actions={actions} lending={lending} scope={{ kind: "home" }} startSearch={adding} />}
    </div>
  );
}
