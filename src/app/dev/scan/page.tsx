"use client";

import { Suspense } from "react";
import { InventoryPopupProvider } from "@/components/inventory/InventoryPopup";
import { InventoryView } from "@/components/inventory/InventoryView";
import { ScanFound } from "@/components/inventory/scan/ScanFound";
import type { InvCategory, Item } from "@/components/inventory/types";
import { MaterialColorsProvider } from "@/components/shell/MaterialColors";
import { ModeProvider } from "@/components/shell/ModeContext";

// A category page's heading with Move and Delete, Scan's list of what it found and the Take window, on
// made-up items: local dev has no sign-in here, so nothing saves. Development only.
const CATS = [{ id: "motors", label: "Motors", noun: "Motor", group: "cots", sheet: false, fields: [], image: null, imageUrl: "/categories/motors.png" }] as unknown as InvCategory[];
const item = (n: number, name: string, inStock: number, over = {}) =>
  ({ id: `00000000-0000-4000-8000-00000000000${n}`, name, category: "motors", categorySet: "motors", specs: {}, inStock, sheet: false, station: null, usage: null, openOrder: null, cotsLinks: [], variants: [], pieces: [], locationId: null, conditionId: null, price: null, note: null, seasonNeed: null, seasonTag: "2027", thumbUrl: "/categories/motors.png", lent: null, borrowed: null, createdAt: new Date("2026-12-27"), ...over }) as unknown as Item;
const ITEMS = [
  item(1, "Kraken X60", 19, { usage: { need: 4, total: 4, covered: 4, parts: [{ status: "In Stock", quantity: 4 }] } }),
  item(2, "Kraken X44 with a long name that needs two lines on a phone", 6, { price: 219 }),
  item(3, "NEO Vortex", 0),
];
const OPTIONS = { robot: { id: "r", name: "Prototypes", prototypes: true, project: false, systems: [{ id: "s1", name: "Intake" }, { id: "s2", name: "Shooter" }] }, lends: [{ id: "l1", name: "5654", use: false }, { id: "l2", name: "School open day", use: true }] };
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production" && window.location.pathname === "/dev/scan") {
  const real = window.fetch;
  window.fetch = (input, init) => (String(input).includes("takeOptions") ? Promise.resolve(new Response(JSON.stringify(OPTIONS), { headers: { "content-type": "application/json" } })) : real(input, init));
}

export default function DevScan() {
  if (process.env.NODE_ENV === "production") return null;
  return (
    <ModeProvider initial="edit" isAdmin>
      <MaterialColorsProvider initial={{}} stamp={1}>
        <InventoryPopupProvider>
          <main className="min-h-screen space-y-6 bg-ink p-4">
            <div className="max-w-md">
              <ScanFound title="Brushless motor" note="It looks like one of these" photo={null} items={ITEMS} categories={CATS} locations={[]} onOpenItem={() => {}} onAgain={() => {}} onNone={() => {}} onDone={() => {}} />
            </div>
            <div className="space-y-4">
              <h1 className="display pr-48 text-3xl sm:pr-72 text-accent">Motors</h1>
              <Suspense>
                <InventoryView items={ITEMS} categories={CATS} groups={[]} locations={[]} conditions={[]} scope={{ kind: "category", id: "motors" }} />
              </Suspense>
            </div>
          </main>
        </InventoryPopupProvider>
      </MaterialColorsProvider>
    </ModeProvider>
  );
}
