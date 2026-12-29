"use client";

import { useTransition } from "react";
import { fabricateSpare } from "@/app/(app)/parts-actions";
import { usePermissions } from "@/components/shell/ModeContext";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { inRobotOf, isInRobot, neededInRobot } from "@/lib/assembly/inRobot";
import { safeAction } from "@/lib/safeAction";
import { sparesShort } from "@/lib/parts/spareCount";
import { isDone } from "@/lib/status";
import { useBom } from "./BomContext";
import type { SaveFn } from "./fields";
import { partTitle, type CardPart } from "./types";

// A spare copy's tag (Robot A, Harel 2026-12-13): it runs through the normal statuses, so the
// tag is what tells the shop it's a spare.
export function SparePill({ className = "" }: { className?: string }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full bg-amber-400 px-2 py-0.5 text-[0.625rem] font-black tracking-wider text-[#111318] uppercase shadow-[0_0_8px_1px_rgba(251,191,36,0.55)] ${className}`}>Spare</span>;
}

// The card's assembly and spare chips: "+2 spare" (the part needs spares), "At assembly" or
// "2/4 in robot" (sent to assembly, not all in yet), and Robot A's "Fabricate spare?" once the
// part is in stock and its spares aren't made yet ("Fabricate N more?" once some are, but fewer
// than it needs are left unused: audit 2026-12-20 §2.5).
export function AssemblyChips({ part }: { part: CardPart }) {
  const { spares } = useBom();
  const short = useSparesShort(part);
  if (part.spareOf) return null;
  const count = inRobotOf(part);
  const atAssembly = !!part.assemblySentAt && !isInRobot(part);
  const offerSpare = spares && part.spareQty > 0 && isDone(part) && short > 0;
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

// "4/8 taken" (Harel, 2026-12-29): some of a bought part's units left the shelf for it, and it waits for
// the rest. A press puts them back, for ones that went back in the drawer.
export function TakenTag({ part, save }: { part: CardPart; save: SaveFn }) {
  const { canWork } = usePermissions();
  const n = Math.min(part.takenQty ?? 0, part.quantity);
  if (n < 1 || part.classification !== "cots" || isDone(part)) return null;
  const look = "shrink-0 rounded-full border border-teal-500/70 px-1.5 py-0.5 text-[0.625rem] font-semibold text-teal-700 tabular-nums dark:text-teal-300";
  const text = `${n}/${part.quantity} taken`;
  if (!canWork) return <span className={look}>{text}</span>;
  return (
    <button
      type="button"
      onClick={async (e) => {
        e.stopPropagation();
        if (await askConfirm({ title: `Put ${n} back on the shelf?`, body: `They count as taken for ${partTitle(part)} until all ${part.quantity} are.`, confirm: "Put back" })) save({ takenQty: 0 });
      }}
      title="Taken off the shelf so far. Press if they went back"
      className={`press tap-area ${look} active:scale-[0.98]`}
    >
      {text}
    </button>
  );
}

// The spares a part still lacks: spare_qty less its copies' pieces not in the robot.
export function useSparesShort(part: CardPart) {
  const { spareCopies } = useBom();
  return sparesShort(part.spareQty, spareCopies?.get(part.id) ?? []);
}

// "Fabricate spare?": releases a spare copy of the part to its fab, with the spares it lacks as its
// amount; "Fabricate N more?" once it has some (a spare used, or more needed).
export function FabricateSpare({ part, big = false }: { part: CardPart; big?: boolean }) {
  const { canWork } = usePermissions();
  const { spareCopies } = useBom();
  const [pending, start] = useTransition();
  const n = useSparesShort(part);
  const more = !!spareCopies?.get(part.id)?.length;
  if (!canWork) return <span className="rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[0.625rem] font-semibold text-amber-600 tabular-nums">{`${n} spare to make`}</span>;
  return (
    <button
      type="button"
      disabled={pending}
      onClick={(e) => {
        e.stopPropagation();
        start(async () => {
          const ok = await askConfirm({
            title: more ? `Fabricate ${n} more spare${n === 1 ? "" : "s"}?` : `Fabricate ${n} spare${n === 1 ? "" : "s"}?`,
            body: more
              ? `${partTitle(part)} needs ${part.spareQty} spare${part.spareQty === 1 ? "" : "s"} and has ${part.spareQty - n} unused. A new spare copy ×${n} is released to its fab, with a Spare tag.`
              : `A spare copy of ${partTitle(part)} ×${n} is released to its fab, with a Spare tag. The part itself stays as it is.`,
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
      {more ? `Fabricate ${n} more?` : "Fabricate spare?"}
    </button>
  );
}
