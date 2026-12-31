// What a system's BOM still waits for, in the order it's done: set up, name, draw, release
// (Harel, 2026-12-31, "What's left"). One meaning for each count, used by the system page's line, the
// robot dashboard's rows and Home, so the numbers never disagree. Pure: the tests read it without React.
import { partsToName } from "@/lib/naming/work";
import { missingFabSetup } from "@/lib/parts/fabSetup";
import { BEFORE_IN_ROUTE, COTS_IN_ROUTE } from "@/config/cots";
import { READY_FOR_QA } from "@/config/statuses";
import { fabPlace } from "@/lib/fab";
import { computeStatus, isBought, isDone, isUnreleased, orderStatus } from "@/lib/status";
import { missingDrawing, releaseReason, staleDrawing, uncheckedDrawing, unlinkedCots } from "./releaseReasons";
import { partTitle, type CardPart } from "./types";

export const STEPS = ["setup", "name", "draw", "release"] as const;
export type Step = (typeof STEPS)[number];
export type WhatsLeft<P> = Record<Step, P[]>;

// The system's name says its codes' digit; null where parts have no codes (a Project).
export type NamedBy = { systemName: string; prototype?: boolean } | null;

// No type, machine, material or shelf item yet, or a suggestion nobody answered.
export const toSetUp = (p: CardPart) => isUnreleased(p) && (p.classification === "undefined" || missingFabSetup(p) || unlinkedCots(p) || !!p.review);

// No drawing, one older than the part, or one nobody looked through. A released part counts too until
// it's made: the shop is waiting for that drawing.
export const toDraw = (p: CardPart) => !isDone(p) && (missingDrawing(p) || staleDrawing(p) || uncheckedDrawing(p));
// Of those, the ones the app draws (again); the rest wait for someone to look at them.
export const toMakeDrawing = (p: CardPart) => missingDrawing(p) || staleDrawing(p);

// Spare copies go with their part, and a part no longer in CAD is nobody's work here.
export function whatsLeft<P extends CardPart>(parts: readonly P[], naming: NamedBy): WhatsLeft<P> {
  const live = parts.filter((p) => !p.spareOf && !p.removedFromCadAt);
  return {
    setup: live.filter(toSetUp),
    name: naming ? toName(live, naming) : [],
    draw: live.filter(toDraw),
    // All it needs is the Release. A drawing nobody looked through only warns there.
    release: live.filter((p) => isUnreleased(p) && !toSetUp(p) && releaseReason(p) === "ready"),
  };
}

// Every made part's code says which are out of order, but only the ones not released yet are work: a
// new name on a part the shop already has would only confuse it.
function toName<P extends CardPart>(live: P[], naming: NonNullable<NamedBy>): P[] {
  const made = live.filter((p) => !p.isManual && p.classification !== "cots");
  const w = partsToName(made.map((p) => ({ id: p.id, name: partTitle(p) })), naming.systemName, !!naming.prototype);
  const ids = new Set([...w.unnamed, ...w.outOfOrder]);
  return made.filter((p) => ids.has(p.id) && isUnreleased(p));
}

export const leftCounts = (left: WhatsLeft<unknown>): Record<Step, number> => ({ setup: left.setup.length, name: left.name.length, draw: left.draw.length, release: left.release.length });

// The step to do now: the first that has work. Null: nothing left.
export const nextStep = (counts: Record<Step, number>): Step | null => STEPS.find((s) => counts[s] > 0) ?? null;

// ---------- Once the shop has it (Harel, 2026-12-31) ----------

// From FAB on the CAD Team manages rather than sets up: what is being made, what waits for its QA, and
// orders past their day (`today` "2026-12-31"), as the Order List's red date has it.
export const MANAGE = ["shop", "qa", "late"] as const;
export type Manage = (typeof MANAGE)[number];
export type Show = Step | Manage;
export const isShow = (v: string | null): v is Show => ([...STEPS, ...MANAGE] as string[]).includes(v ?? "");

export function managing<P extends CardPart>(parts: readonly P[], today: string): Record<Manage, P[]> {
  const live = parts.filter((p) => !p.removedFromCadAt);
  const waiting: string[] = [...BEFORE_IN_ROUTE, COTS_IN_ROUTE];
  return {
    shop: live.filter((p) => fabPlace(p) !== null && computeStatus(p) !== READY_FOR_QA),
    qa: live.filter((p) => computeStatus(p) === READY_FOR_QA),
    late: live.filter((p) => isBought(p) && !!p.cotsDeliveryDate && p.cotsDeliveryDate < today && waiting.includes(orderStatus(p))),
  };
}
