// Which notifications a part edit causes (plan/web-push.md): pure, so applyEachPartChanges can
// collect them inside its transaction and the tests can check them without a database.
import { COTS_ARRIVED, COTS_IN_STOCK, COTS_RELEASED, type CotsStatusName } from "@/config/cots";
import { READY_FOR_QA } from "@/config/statuses";
import { computeStatus, isBought, orderStatus, type StatusInput } from "@/lib/status";

export type PartEventRow = StatusInput & {
  id: string;
  systemId: string | null;
  robotId: string | null;
  displayName: string | null;
  onshapeName: string | null;
  removedFromCadAt?: Date | null;
  spareOf?: string | null;
};

export type PartEvent = { kind: "qa" | "arrived" | "order" | "spare"; partId: string; systemId: string | null; robotId: string | null; name: string };

// Still on its way: an order that reaches Arrived or In Stock from one of these has arrived.
const ON_ORDER: CotsStatusName[] = ["In Order List", "Seen", "In Route"];
const HERE: CotsStatusName[] = [COTS_ARRIVED, COTS_IN_STOCK];

// `counted`: the shelf already covered it (In Stock from the shelf's count), so nothing arrived.
export function partEvents(before: PartEventRow, after: PartEventRow, { counted = false }: { counted?: boolean } = {}): PartEvent[] {
  // CAD removed it while it was on its way: it goes to the shelf, and nobody waits for it.
  if (after.removedFromCadAt) return [];
  const name = after.displayName ?? after.onshapeName ?? "Unnamed part";
  const base = { partId: after.id, systemId: after.systemId, robotId: after.robotId, name };
  const out: PartEvent[] = [];
  if (computeStatus(after) === READY_FOR_QA && computeStatus(before) !== READY_FOR_QA) out.push({ kind: "qa", ...base });
  // A bought part just released: it waits on the Orders page to be ordered.
  if (isBought(after) && isBought(before) && orderStatus(after) === COTS_RELEASED && orderStatus(before) !== COTS_RELEASED) out.push({ kind: "order", ...base });
  if (!counted && isBought(after) && isBought(before) && HERE.includes(orderStatus(after)) && ON_ORDER.includes(orderStatus(before))) out.push({ kind: "arrived", ...base });
  // A copy made for a broken robot may be waited for (Robot issues): once it's past QA.
  const inStock = (p: PartEventRow) => computeStatus(p) === "In Stock";
  if (after.spareOf && inStock(after) && !inStock(before)) out.push({ kind: "spare", ...base });
  return out;
}
