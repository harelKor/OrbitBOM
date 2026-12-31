// How many copies of a part are here to build with, and where the rest are (plan/missing-to-start.md,
// Harel 2026-12-24). Pure: the loader (lib/data/assembly.ts) hands in the part's row and its shelf.
import { COTS_ARRIVED, COTS_IN_ROUTE, COTS_IN_STOCK, COTS_ORDERED, isCotsStatusName } from "@/config/cots";
import { getMachine } from "@/config/machines";
import { READY_FOR_QA } from "@/config/statuses";
import { computeStatus, partStatusLabel, processesOf, releasedQuantityOf, stageOf, statusMachine, type StatusInput } from "@/lib/status";

// Where copies that aren't here are. "machine": `name` is the machine's or the factory's.
export type Where =
  | { kind: "unreleased" | "production" | "post" | "qa" | "remade" | "unordered" | "orderlist" | "route" | "arrived" | "shelf" }
  | { kind: "machine"; name: string; factory: boolean };

// What brings the copies that aren't here: its last QA, putting away what arrived, an order on its way, or
// the shop (or a factory) finishing it. `copies`: how many are here after it. `order`: the parts of one
// order share it (its vendor and date); null when neither is written.
export type Coming = { copies: number; how: "qa" | "arrived" | "order" | "made"; vendor?: string | null; order?: string | null };

export type PartStock = {
  have: number; // copies here, the ones in the robot included
  inRobot: number;
  inStock: boolean; // its card is In Stock (or in the robot): its copies can be counted into the robot
  made: number; // finished copies of a part still being made: shown, never counted (QA passes the part whole)
  status: string; // its status as its pill says it
  where: Where; // where the copies that aren't here are
  due: string | null; // an order's expected date (yyyy-mm-dd); made parts have none
  item: string | null; // a bought part's inventory item: the robot's parts of one item share its stock
  place: string | null; // the drawer or zone (inventory_locations id) its copies wait in
  sent: boolean; // sent to assembly: its copies are on the assembly table, not in the drawer
  coming?: Coming; // left out when nothing on its way brings any: not released, not ordered yet
};

// `covered`: what the shelf covers of a linked bought part (computeUsage); null when it isn't linked,
// is a sheet item, or its robot isn't counted. `order`: the newest order of its item that is on its way.
// `ordered`: units its own card orders; `refill`: units of a refill order on its way that count for it.
export type ShelfOf = { itemId: string; covered: number; order: { status: string; due: string | null; vendor?: string | null } | null; ordered?: number; refill?: number };
export type StockRow = StatusInput & { stockCount: number; cotsDeliveryDate: string | null; assemblySentAt: Date | null; vendor?: string | null };

const orderWhere = (status: string): Where["kind"] | null =>
  status === COTS_ARRIVED ? "arrived" : status === COTS_IN_ROUTE ? "route" : status === COTS_ORDERED || status === "Seen" ? "orderlist" : null;

export function stockOf(part: StockRow, shelf: ShelfOf | null, place: string | null): PartStock {
  const need = Math.max(part.quantity, 0);
  const inRobot = Math.min(Math.max(part.inRobot ?? 0, 0), need);
  const status = computeStatus(part);
  const base = { inRobot, inStock: status === COTS_IN_STOCK, status: partStatusLabel(part), place, sent: !!part.assemblySentAt, made: 0, due: null, item: null };
  if (part.classification === "cots") {
    // The shelf's count holds the copies in the robot too (moving a part in doesn't take it off), so
    // the bigger of the two, never their sum.
    const loose = status === READY_FOR_QA ? 0 : shelf ? shelf.covered : status === COTS_IN_STOCK ? need : part.stockCount;
    const own = orderWhere(status);
    const other = !own && shelf?.order ? orderWhere(shelf.order.status) : null;
    const kind = status === READY_FOR_QA ? "qa" : (own ?? other ?? (status === COTS_IN_STOCK ? "shelf" : "unordered"));
    const due = own ? part.cotsDeliveryDate : other ? shelf!.order!.due : null;
    const have = Math.min(need, Math.max(Math.floor(loose), inRobot));
    // Another card's order brings this one only what a refill has to spare for it.
    const more = kind === "qa" ? need : own ? (shelf?.ordered ?? need) : (shelf?.refill ?? 0);
    const how = kind === "qa" || kind === "arrived" ? kind : kind === "route" ? "order" : null;
    const vendor = (own ? part.vendor : other ? shelf!.order!.vendor : null) ?? null;
    const coming: Coming | null = how && more > 0 && have < need ? { copies: Math.min(need, have + more), how, ...(how === "order" && { vendor, order: vendor || due ? `${vendor ?? ""}|${due ?? ""}` : null }) } : null;
    return { ...base, have, where: { kind } as Where, due: kind === "arrived" ? null : due, item: shelf?.itemId ?? null, ...(coming && { coming }) };
  }
  // A made part: everything it was released at once QA passed it (In Stock), else nothing. Ready for
  // QA isn't here yet (Harel, 2026-12-24), though isDone counts it as done.
  if (status === COTS_IN_STOCK) {
    // CAD raised the quantity after the release: the extra copies were never released.
    return { ...base, have: Math.min(need, Math.max(releasedQuantityOf(part) ?? need, inRobot)), where: { kind: "unreleased" } };
  }
  const last = processesOf(part).filter((p) => p.machine).at(-1);
  const where = madeWhere(part, status);
  const coming = madeComing(part, status, where, need);
  // The ones in the robot from before CAD asked for more are still in it (Harel, 2026-12-29).
  return { ...base, have: inRobot, made: Math.min(need, last?.done ?? 0), where, due: orderWhere(status) && status !== COTS_ARRIVED ? part.cotsDeliveryDate : null, ...(coming && { coming }) };
}

// A made part comes whole, at the amount it was released. Not one that waits for CAD to release it, or whose
// material is still to be bought; a QA between two processes isn't its last.
function madeComing(part: StatusInput, status: string, where: Where, need: number): Coming | null {
  if (status === "Secondary Production" || !["qa", "machine", "production", "post", "remade"].includes(where.kind)) return null;
  const copies = Math.min(need, releasedQuantityOf(part) ?? need);
  return copies > 0 ? { copies, how: where.kind === "qa" && !stageOf(part).midQa ? "qa" : "made" } : null;
}

function madeWhere(part: StatusInput, status: string): Where {
  if (status === "Not Started") return { kind: "unreleased" };
  if (status === READY_FOR_QA) return { kind: "qa" };
  if (status === "Post Processing") return { kind: "post" };
  if (status === "Reproduction" || status === "Secondary Production") return { kind: "remade" };
  // Bought as its Process 1 and not here yet.
  const order = orderWhere(status);
  if (order) return { kind: order } as Where;
  const id = statusMachine(part);
  const m = id ? getMachine(id) : undefined;
  if (!m) return { kind: id && isCotsStatusName(status) ? "unordered" : "production" };
  return { kind: "machine", name: m.name, factory: m.kind === "factory" || !!m.factoryFab };
}
