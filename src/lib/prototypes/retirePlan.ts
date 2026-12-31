import { COTS_ARRIVED, COTS_DEFAULT_STATUS, COTS_IN_ROUTE, COTS_IN_STOCK, ORDER_STATUSES } from "@/config/cots";
import { heldBy } from "@/lib/inventory/usage";
import type { PartChanges } from "@/lib/parts/changes";
import { computeStatus, isBought, isDone, orderStatus, type StatusInput } from "@/lib/status";

// Retiring a prototype (Harel, 2026-12-31), decided per part. What isn't finished goes back to Not
// Started, so it leaves Shop Fab, Factory Fab, 3D Printing, Orders and the QA queues by itself: they all
// go by status. What was made stays as it is. Pure: the page counts with it, the server saves with it.

export type RetirePart = StatusInput & { quantity: number; takenQty?: number; inventoryItemId: string | null };

const ON_THE_WAY: string[] = [COTS_IN_ROUTE, COTS_ARRIVED];
const READY_FOR_QA = "Ready for QA";

// "way": bought, or sent to a factory, and not here yet. It stays where it is, or nobody would expect it.
export type Stop = "make" | "qa" | "order" | "way";
export function whatStops(p: RetirePart): Stop | null {
  const status = computeStatus(p);
  if (status === COTS_DEFAULT_STATUS) return null;
  if (isBought(p)) {
    const order = orderStatus(p);
    if (ON_THE_WAY.includes(order)) return "way";
    if (order === "Released" || (order !== COTS_IN_STOCK && (ORDER_STATUSES as string[]).includes(order))) return "order";
  }
  if (status === "In Factory") return "way";
  if (status === READY_FOR_QA) return "qa";
  return isDone(p) ? null : "make";
}

// The units of its item it holds, though the item's count keeps them (lib/inventory/usage.ts). A made
// part's item is only its material.
export const unitsHeld = (p: RetirePart) => (p.classification === "cots" && p.inventoryItemId ? heldBy({ status: orderStatus(p), quantity: p.quantity, taken: p.takenQty }) : 0);

// Its units are back on the shelf. The item's count had them all along, so nothing is added to it: the
// line only stops holding them. One still on its way keeps its order.
export const giveBack = (p: RetirePart): PartChanges => (whatStops(p) === "way" ? { takenQty: 0 } : { status: COTS_DEFAULT_STATUS, takenQty: 0 });

// What Retire changes on a part; `back`: the member ticked its units as back on the shelf.
export function retireChanges(p: RetirePart, back: boolean): PartChanges {
  if (back && unitsHeld(p) > 0) return giveBack(p);
  const stop = whatStops(p);
  if (!stop || stop === "way") return {};
  // A bought part that came and wasn't checked yet: it is here, so it stays In Stock.
  if (stop === "qa" && p.classification === "cots") return { qa: "approve" };
  return { status: COTS_DEFAULT_STATUS };
}
