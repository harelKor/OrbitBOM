"use client";

import { useState } from "react";
import { BomProvider } from "@/components/bom/BomContext";
import { ManualPartDialog } from "@/components/bom/ManualPartDialog";
import { PartCard } from "@/components/bom/PartCard";
import { PartDetailsProvider } from "@/components/bom/PartDetailsHost";
import { PartList, PartListRow } from "@/components/bom/PartListRow";
import type { CardPart, Shelf } from "@/components/bom/types";
import { InventoryPopupProvider } from "@/components/inventory/InventoryPopup";
import { MaterialColorsProvider } from "@/components/shell/MaterialColors";
import { ModeProvider } from "@/components/shell/ModeContext";
import type { MaterialGroup } from "@/lib/data/materials";

// Bought parts on the BOM (as their inventory item, with the In Stock? cloud) and Add Manual Part's
// inventory search, on made-up parts: local dev has no sign-in here, so nothing saves. Development only.
const shelf = (over: Partial<Shelf>): Shelf => ({ itemId: "00000000-0000-4000-8000-000000000001", itemName: "Kraken X60", sheet: false, inStock: 19, need: 4, total: 4, covered: 4, free: 15, restock: false, met: false, thumbUrl: "/categories/motors.png", ...over });
let n = 0;
const part = (over: Partial<CardPart>) =>
  ({ id: `dev${n++}`, systemId: "s", systemName: "100 Intake", classification: "cots", material: null, quantity: 4, process1: null, addedProcesses: [], displayName: null, onshapeName: null, inventoryItemId: null, thumbUrl: null, files: [], groups: [], isManual: false, note: null, cotsLinks: [{ url: "https://example.com/kraken" }], unitPrice: null, stockCount: 0, spareQty: 0, inRobot: 0, lastModifiedAt: new Date("2026-12-27"), ...over }) as unknown as CardPart;
const PARTS = [
  part({ displayName: "WCP-0940 motor", shelf: shelf({}) }),
  part({ displayName: "belt", isManual: true, shelf: shelf({ itemName: "HTD 5mm belt, 9 mm wide, 120 teeth", inStock: 120, covered: 12, thumbUrl: "/categories/belts.png" }), quantity: 12, note: "Check the width before cutting" }),
  part({ displayName: "Bearing 8mm", shelf: shelf({ itemName: "Bearing 8×16×5", covered: 1, inStock: 1, thumbUrl: "/categories/bearings.png" }) }),
  part({ displayName: "Not linked: opens the shop", thumbUrl: "/categories/wheels.png" }),
];
const item = (id: string, name: string, stock: string) => ({ id: `00000000-0000-4000-8000-0000000000${id}`, name, label: name, stock, specs: {} });
const ITEMS: MaterialGroup[] = [
  { id: "square-tubes", label: "Box tubes", raw: true, items: [item("20", "Box tube 1x2", "7")] },
  { id: "motors", label: "Motors", raw: false, items: [item("01", "Kraken X60", "19"), item("02", "Kraken X44", "6")] },
  { id: "bearings", label: "Bearings", raw: false, items: [item("03", "Bearing 8×16×5", "40"), item("04", "Flanged bearing 1/2 hex", "22")] },
];
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production" && window.location.pathname === "/dev/bought-parts") {
  const real = window.fetch;
  window.fetch = (input, init) => (String(input) === "/api/materials" ? Promise.resolve(new Response(JSON.stringify(ITEMS))) : real(input, init));
}

export default function DevBoughtParts() {
  const [open, setOpen] = useState(false);
  if (process.env.NODE_ENV === "production") return null;
  return (
    <ModeProvider initial="edit" isAdmin>
      <MaterialColorsProvider initial={{}} stamp={1}>
        <InventoryPopupProvider>
          <BomProvider value={{ inventory: [], isAdmin: true }}>
            <PartDetailsProvider>
              <main className="min-h-screen space-y-4 bg-ink p-4 md:p-6">
                <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
                  Manual part
                </button>
                <div className="card-grid">
                  {PARTS.map((p) => (
                    <PartCard key={p.id} part={p} save={() => {}} />
                  ))}
                </div>
                <PartList>
                  {PARTS.map((p) => (
                    <PartListRow key={p.id} part={p} save={() => {}} />
                  ))}
                </PartList>
                <ManualPartDialog systemId="s" open={open} onClose={() => setOpen(false)} />
              </main>
            </PartDetailsProvider>
          </BomProvider>
        </InventoryPopupProvider>
      </MaterialColorsProvider>
    </ModeProvider>
  );
}
