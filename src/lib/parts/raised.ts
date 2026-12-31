// How much CAD raised a bought part's quantity since its order's amount was decided (typed, or kept
// when it went In Route), read back from the part's history. Pure.
//
// Only what was raised since then goes back to the Order List when the order arrives (orderRest.ts,
// Harel 2026-12-31): someone who typed fewer than the part needs meant to, and a wrong count on the
// shelf must not order the same part again and again.

export type AmountRow = { field: string; oldValue: unknown; newValue: unknown; via: string; batchId: string; at: Date };

// `rows`: the part's "quantity" and "orderQty" history, in any order.
export function raisedSinceOrder(part: { quantity: number; orderQty: number | null }, rows: AmountRow[]): number {
  if (part.orderQty == null) return 0;
  const sorted = [...rows].sort((a, b) => +b.at - +a.at);
  const batches = [...new Set(sorted.map((r) => r.batchId))].map((id) => sorted.filter((r) => r.batchId === id));
  const amounts = batches.flatMap((b) => b.filter((r) => r.field === "orderQty"));
  let quantity = part.quantity; // what it was at the point reached, going back in time
  for (const batch of batches) {
    const decided = batch.some((r) => r.field === "orderQty" && decides(r, amounts));
    const before = batch.find((r) => r.field === "quantity");
    // A member's amount is for the quantity saved with it; a sync's was kept before CAD's quantity went in.
    if (decided && batch[0].via !== "sync") return Math.max(0, part.quantity - quantity);
    if (before) quantity = Number(before.oldValue ?? quantity);
    if (decided) return Math.max(0, part.quantity - quantity);
  }
  return 0;
}

// An amount that went down is an order arriving bit by bit, and one that came back as it was is an
// undo: neither decides anything.
function decides(row: AmountRow, newestFirst: AmountRow[]): boolean {
  if (row.newValue == null) return false;
  if (row.oldValue != null) return Number(row.newValue) > Number(row.oldValue);
  const earlier = newestFirst[newestFirst.indexOf(row) + 1];
  return !(earlier && earlier.newValue == null && Number(earlier.oldValue) === Number(row.newValue));
}
