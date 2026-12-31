import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { inIds } from "@/db/ids";
import { releasedQuantity } from "@/lib/parts/released";
import { parseOnshapeUrl } from "@/lib/onshape/url";
import { Notice } from "@/components/ui/Notice";
import { madeParts } from "./madeParts";

const { groupMembers, partGroups, parts, systems } = schema;

// How many names show before "+N more" folds the rest (Harel, 2026-12-31: compact).
const SHOWN = 5;

// The robot's systems this Onshape document is linked to (Final, Basepart or its Part Studio), and
// the one the panel is on. Only this robot's: Robot A and Robot B share documents as branches.
async function systemsHere(robotId: string, systemId: string | null, did: string): Promise<string[]> {
  const rows = await db
    .select({ id: systems.id, assemblyUrl: systems.assemblyUrl, basepartUrl: systems.basepartUrl, basepartStudioUrl: systems.basepartStudioUrl })
    .from(systems)
    .where(eq(systems.robotId, robotId));
  const inDoc = (url: string | null) => (url ? parseOnshapeUrl(url)?.did === did : false);
  return rows.filter((s) => s.id === systemId || inDoc(s.assemblyUrl) || inDoc(s.basepartUrl) || inDoc(s.basepartStudioUrl)).map((s) => s.id);
}

// The panel home's amber note: in-house parts here that are batched, being made or made, from our
// own database only (no Onshape calls).
export async function MadeHere({ robotId, systemId, did }: { robotId: string; systemId: string | null; did: string }) {
  const ids = await systemsHere(robotId, systemId, did);
  if (!ids.length) return null;
  const [rows, batched] = await Promise.all([
    db
      .select({
        id: parts.id,
        displayName: parts.displayName,
        onshapeName: parts.onshapeName,
        classification: parts.classification,
        quantity: parts.quantity,
        releasedQuantity,
        designState: parts.designState,
        process1: parts.process1,
        doneProcess1: parts.doneProcess1,
        addedProcesses: parts.addedProcesses,
        qaHeld: parts.qaHeld,
        cotsQa: parts.cotsQa,
        inRobot: parts.inRobot,
        spareOf: parts.spareOf,
      })
      .from(parts)
      .where(and(inIds(parts.systemId, ids), eq(parts.classification, "inhouse"), isNull(parts.removedFromCadAt), isNull(parts.dismissedAt))),
    // Fab batches are the groups with a machine.
    db
      .selectDistinct({ partId: groupMembers.partId })
      .from(groupMembers)
      .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
      .innerJoin(parts, eq(parts.id, groupMembers.partId))
      .where(and(inIds(parts.systemId, ids), isNotNull(partGroups.machine))),
  ]);
  const inBatch = new Set(batched.map((b) => b.partId));
  const made = madeParts(rows.map((r) => ({ ...r, name: r.displayName ?? r.onshapeName ?? "Unnamed part", inBatch: inBatch.has(r.id) })));
  if (!made.length) return null;
  const n = made.length;
  const allMaking = made.every((p) => !p.done);
  const title = allMaking ? (n === 1 ? "1 part here is being made" : `${n} parts here are being made`) : n === 1 ? "1 part here is made" : `${n} parts here are made or being made`;
  const line = (p: (typeof made)[number]) => (
    <li key={p.id} className="flex items-baseline justify-between gap-2">
      <span className="min-w-0 truncate" translate="no">
        {p.name}
      </span>
      <span className="shrink-0 text-xs">{p.status}</span>
    </li>
  );
  return (
    <Notice tone="warning">
      <p className="font-semibold">⚠ {title}</p>
      <p className="text-xs opacity-80">Changing them in Onshape means the shop may make them again.</p>
      <ul className="mt-1 space-y-0.5">{made.slice(0, SHOWN).map(line)}</ul>
      {n > SHOWN && (
        <details className="mt-0.5">
          <summary className="flex min-h-9 cursor-pointer items-center text-xs font-semibold select-none">+{n - SHOWN} more</summary>
          <ul className="space-y-0.5">{made.slice(SHOWN).map(line)}</ul>
        </details>
      )}
    </Notice>
  );
}
