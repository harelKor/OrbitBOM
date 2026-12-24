import "server-only";
import { cache as perRender } from "react";
import { and, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { releasedQuantity } from "@/lib/parts/released";
import { cachedRows } from "./cache";

const { parts } = schema;

const partXmin = sql<string>`"parts"."xmin"::text`;
// The columns computeStatus needs.
const columns = {
  id: parts.id,
  xmin: partXmin,
  systemId: parts.systemId,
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
};

// Every live part's status columns, once per server render: the side panels, a robot's and a
// system's completion all count from this one list, and a save re-reads only the parts it changed
// (cachedRows). Parts removed from CAD are kept but don't count. Don't change the rows: the layout
// and the page share them.
export const liveStatusRows = perRender(() => {
  const live = isNull(parts.removedFromCadAt);
  return cachedRows("parts", ["parts"], {
    all: db.select(columns).from(parts).where(live),
    manifest: () => db.select({ id: parts.id, v: partXmin }).from(parts).where(live),
    some: (ids) => db.select(columns).from(parts).where(and(live, inArray(parts.id, ids))),
    idOf: (r) => r.id,
    vOf: (r) => r.xmin,
  });
});
