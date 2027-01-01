"use client";

import { useTransition } from "react";
import { declareOut } from "@/app/(app)/inventory/actions";
import { useCan } from "@/components/shell/ModeContext";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { safeAction } from "@/lib/safeAction";

// "We're out" (Harel, 2027-01-01): the shelf is empty, whatever the count says. One press puts the count
// right and orders more (lib/inventory/out.ts). Asked first only when the count still says there are some.
export function OutButton({ itemId, left, className = "btn min-h-9 active:scale-[0.98] pointer-coarse:min-h-11", onDone }: { itemId: string; left: number; className?: string; onDone?: () => void }) {
  const work = useCan("work");
  const [pending, start] = useTransition();
  if (!work) return null;
  const press = async () => {
    if (left > 0 && !(await askConfirm({ title: "Is the shelf empty?", body: "The count goes to 0 and more is ordered.", confirm: "We're out" }))) return;
    start(async () => {
      const r = await safeAction(() => declareOut(itemId));
      if (r.error) return toast(r.error, true);
      if (r.message) toast(r.message);
      onDone?.();
    });
  };
  return (
    <button type="button" className={className} disabled={pending} onClick={(e) => (e.stopPropagation(), void press())}>
      {"We're out"}
    </button>
  );
}
