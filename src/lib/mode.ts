import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { can, effectiveMode, isSpecReset, MODE_COOKIE, RELEASE_STATUS, statusDenied, type Capability, type Mode } from "@/components/shell/mode";
import { areaOf, buyingNow, computeStatus, isUnreleased, type StatusInput } from "@/lib/status";
import { LATHE_NEEDS_DRAWING, mustHaveDrawing } from "@/lib/parts/kind";
import { db, schema } from "@/db";
import { getMember, requireMember, type Member } from "@/lib/auth";
import { cotsLinkDenied } from "@/lib/parts/cotsLink";
import { inRobotDenied } from "@/lib/assembly/inRobot";
import { fabSetupDenied } from "@/lib/parts/fabSetup";
import { RefusedError } from "@/lib/refused";
import { isUuid } from "@/lib/uuid";
import { releasedQuantity } from "@/lib/parts/released";

// The signed-in member's effective mode: an admin's Edit | CAD | Build pick (Edit without one),
// else their team, else "none". Server actions check it too, so a preview is the real thing.
export async function getMode(): Promise<Mode> {
  const member = await getMember();
  if (!member) return "none";
  return effectiveMode(member, (await cookies()).get(MODE_COOKIE)?.value);
}

export async function isEditMode() {
  return (await getMode()) === "edit";
}

export async function hasCapability(cap: Capability) {
  return can(await getMode(), cap);
}

// For server actions: the member, if their mode allows `cap`; otherwise the action fails.
export async function requireCapability(cap: Capability): Promise<Member> {
  const member = await requireMember();
  if (!can(effectiveMode(member, (await cookies()).get(MODE_COOKIE)?.value), cap)) throw new RefusedError(DENIED[cap]);
  return member;
}

// The same as an answer instead of a throw, for actions that return `{ error }`: production hides a
// thrown message, so the member would read "Check the connection" instead of why it was refused.
export async function checkCapability(cap: Capability): Promise<{ member: Member; error?: undefined } | { member?: undefined; error: string }> {
  const member = await requireMember();
  if (!can(effectiveMode(member, (await cookies()).get(MODE_COOKIE)?.value), cap)) return { error: DENIED[cap] };
  return { member };
}

export const DENIED: Record<Capability, string> = {
  work: "Ask an admin to put you on a team (Build or CAD) to make changes.",
  draw: "Only the CAD Team can make drawings.",
  review: "Only the CAD Team can review parts.",
  sync: "Only the CAD Team can sync from Onshape.",
  classify: "Only the CAD Team can change a part's type (COTS, In-House or Undefined).",
  shape: "Only the CAD Team can bulk edit, merge or add parts.",
  instruct: "Only the CAD Team can write assembly steps.",
  check: "Only the CAD Team can run the design check.",
  discard: "Ask an admin to put you on a team (Build or CAD) to delete items.",
  manage: "Only an admin in Edit mode can do this.",
};

// For server actions that set a status: why the member's mode can't give these parts `status`
// (statusDenied in mode.ts), or null when it can. COTS parts follow their own rule, and in every
// mode a COTS part needs its inventory item for Released and the Order List (cotsLinkDenied), and a
// made part its machine and material for Released (fabSetupDenied).
export async function statusChangeDenied(partIds: string[], changes: StatusChange): Promise<string | null> {
  return statusChangeDeniedFor(() => getMode(), partIds, changes);
}

type StatusChange = { status?: string; note?: string | null; inventoryItemId?: string | null; classification?: string; material?: string | null; process1?: string | null };

// The same, for a mode that doesn't come from this request's cookies (MCP: effectiveMode(member)).
export const QA_IN_CHECKLIST = "Approve QA in the part's QA checklist (the big check on a Ready QA card): every line must pass first.";

export async function statusChangeDeniedFor(mode: Mode | (() => Promise<Mode>), partIds: string[], changes: StatusChange): Promise<string | null> {
  // Approving QA goes through the part's checklist, every line passed (Harel, 2026-12-17, lib/qa/).
  if ((changes as { qa?: string }).qa === "approve") return QA_IN_CHECKLIST;
  if (changes.status === undefined && changes.inventoryItemId !== null) return null;
  const ids = partIds.filter(isUuid);
  const rows = ids.length
    ? await db
        .select({
          id: schema.parts.id,
          spareOf: schema.parts.spareOf,
          classification: schema.parts.classification,
          inventoryItemId: schema.parts.inventoryItemId,
          designState: schema.parts.designState,
          material: schema.parts.material,
          quantity: schema.parts.quantity,
          releasedQuantity,
          process1: schema.parts.process1,
          doneProcess1: schema.parts.doneProcess1,
          addedProcesses: schema.parts.addedProcesses,
          qaHeld: schema.parts.qaHeld,
          cotsQa: schema.parts.cotsQa,
          inRobot: schema.parts.inRobot,
        })
        .from(schema.parts)
        .where(inArray(schema.parts.id, ids))
    : [];
  for (const r of rows) {
    const denied = cotsLinkDenied(r, changes) ?? fabSetupDenied(r, changes) ?? inRobotDenied(r, changes.status);
    if (denied) return denied;
  }
  if (!changes.status) return null;
  if (changes.status === RELEASE_STATUS && (await latheDrawingMissing(rows))) return LATHE_NEEDS_DRAWING;
  const m = typeof mode === "function" ? await mode() : mode;
  // Each kind of part once: COTS, made at a Factory Fab factory, on a team printer, or in the shop.
  const kinds = new Map(
    rows.map((r) => {
      // A part bought as its Process 1 follows the COTS rules while it is on the COTS page.
      const kind = { cots: r.classification === "cots" || buyingNow(r), factory: areaOf(r) === "factory", print: areaOf(r) === "print", passed: computeStatus(r) === "In Stock" };
      return [JSON.stringify(kind), kind];
    }),
  );
  if (!kinds.size) kinds.set("", { cots: false, factory: false, print: false, passed: false });
  for (const kind of kinds.values()) {
    const denied = statusDenied(m, changes.status, { ...kind, note: changes.note, reset: isSpecReset(changes) });
    if (denied) return denied;
  }
  return null;
}

// Whether any of these is a lathe part being released for the first time with no drawing: neither
// one made here nor a file (Harel, 2026-12-22). A spare copy goes by its part's.
async function latheDrawingMissing(rows: (StatusInput & { id: string; spareOf: string | null })[]): Promise<boolean> {
  const ids = [...new Set(rows.filter((r) => mustHaveDrawing(r) && isUnreleased(r)).map((r) => r.spareOf ?? r.id))];
  if (!ids.length) return false;
  const [made, files] = await Promise.all([
    db.select({ id: schema.partDrawings.partId }).from(schema.partDrawings).where(inArray(schema.partDrawings.partId, ids)),
    db.select({ id: schema.partFiles.partId }).from(schema.partFiles).where(and(inArray(schema.partFiles.partId, ids), eq(schema.partFiles.type, "drawing"))),
  ]);
  const has = new Set([...made, ...files].map((r) => r.id));
  return ids.some((id) => !has.has(id));
}
