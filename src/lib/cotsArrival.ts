import { COTS_IN_STOCK } from "@/config/cots";
import type { PartChanges } from "@/lib/parts/changes";

// How many of an order line came (2026-12-24), shared out over its parts in order: a part whose
// whole amount came goes In Stock, one that got some keeps the rest on its way (`arrivedQty`, see
// applyEachPartChanges), and one that got none stays as it is. More than was ordered goes with the
// last part. A part that orders none waits for the rest of its line.
export function spreadArrived(members: { id: string; amount: number }[], came: number, changes: PartChanges = {}): { id: string; changes: PartChanges }[] {
  const { arrivedQty: _, arrivedOf: __, ...rest } = changes;
  void [_, __];
  const total = members.reduce((n, m) => n + m.amount, 0);
  const buying = members.filter((m) => m.amount > 0);
  const last = (buying.at(-1) ?? members.at(-1))?.id;
  let left = came;
  return members.flatMap((m) => {
    const take = m.id === last ? left : Math.min(left, m.amount);
    left -= take;
    if (take <= 0 && (m.amount > 0 || came < total)) return [];
    return [{ id: m.id, changes: { ...rest, status: COTS_IN_STOCK, ...(take !== m.amount && { arrivedQty: take }), arrivedOf: m.amount } }];
  });
}
