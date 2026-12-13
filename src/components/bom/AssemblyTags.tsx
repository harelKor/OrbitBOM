"use client";

import { useTransition } from "react";
import { fabricateSpare } from "@/app/(app)/parts-actions";
import { usePermissions } from "@/components/shell/ModeContext";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { inRobotOf, isInRobot, neededInRobot } from "@/lib/assembly/inRobot";
import { safeAction } from "@/lib/safeAction";
import { isDone } from "@/lib/status";
import { useBom } from "./BomContext";
import { partTitle, type CardPart } from "./types";

// A spare copy's tag (Robot A, Harel 2026-12-13): it runs through the normal statuses, so the
// tag is what tells the shop it's a spare.
export function SparePill({ className = "" }: { className?: string }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full bg-amber-400 px-2 py-0.5 text-[0.625rem] font-black tracking-wider text-[#111318] uppercase shadow-[0_0_8px_1px_rgba(251,191,36,0.55)] ${className}`}>Spare</span>;
}

// The card's assembly and spare chips: "+2 spare" (the part needs spares), "At assembly" or
// "2/4 in robot" (sent to assembly, not all in yet), and Robot A's "Fabricate spare?" once the
// part is in stock and its spares aren't made yet.
export function AssemblyChips({ part }: { part: CardPart }) {
  const { spares, spareMade } = useBom();
  if (part.spareOf) return null;
  const count = inRobotOf(part);
  const atAssembly = !!part.assemblySentAt && !isInRobot(part);
  const offerSpare = spares && part.spareQty > 0 && isDone(part) && !spareMade?.has(part.id);
  if (!part.spareQty && !atAssembly && !offerSpare) return null;
  return (
    <>
      {part.spareQty > 0 && !offerSpare && (
        <span className="rounded-full border border-amber-400/70 px-1.5 py-0.5 text-[0.625rem] font-semibold text-amber-600 tabular-nums" title={`Needs ${part.spareQty} spare${part.spareQty === 1 ? "" : "s"} on top of its ${part.quantity}`}>
          +{part.spareQty} spare
        </span>
      )}
      {atAssembly && (
        <span className="rounded-full border border-purple-400/70 px-1.5 py-0.5 text-[0.625rem] font-semibold text-purple-600 tabular-nums" title="Sent to assembly">
          {count > 0 ? `${count}/${neededInRobot(part)} in robot` : "At assembly"}
        </span>
      )}
      {offerSpare && <FabricateSpare part={part} />}
    </>
  );
}

// "Fabricate spare?": releases a spare copy of the part to its fab, with the spares as its amount.
export function FabricateSpare({ part, big = false }: { part: CardPart; big?: boolean }) {
  const { canWork } = usePermissions();
  const [pending, start] = useTransition();
  if (!canWork) return <span className="rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[0.625rem] font-semibold text-amber-600 tabular-nums">{part.spareQty} spare to make</span>;
  return (
    <button
      type="button"
      disabled={pending}
      onClick={(e) => {
        e.stopPropagation();
        start(async () => {
          const ok = await askConfirm({
            title: `Fabricate ${part.spareQty} spare${part.spareQty === 1 ? "" : "s"}?`,
            body: `A spare copy of ${partTitle(part)} ×${part.spareQty} is released to its fab, with a Spare tag. The part itself stays as it is.`,
            confirm: "Fabricate spare",
          });
          if (!ok) return;
          const r = await safeAction(() => fabricateSpare(part.id));
          if (r.error) toast(r.error, true);
          else toast(`Spare of ${partTitle(part)} released.`);
        });
      }}
      className={`press inline-flex items-center rounded-full bg-amber-400 font-bold text-[#111318] shadow-sm hover:bg-amber-300 active:scale-[0.98] disabled:opacity-60 pointer-coarse:min-h-9 ${big ? "h-9 px-3 text-sm" : "px-2 py-0.5 text-[0.6875rem]"}`}
    >
      Fabricate spare?
    </button>
  );
}
