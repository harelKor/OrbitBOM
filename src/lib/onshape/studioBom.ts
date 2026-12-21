// A prototype synced from a Part Studio (Harel, 2026-12-20): its BOM is every solid part in the
// Part Studio, one of each, read from the parts' properties (Name, Part number, Description,
// Material, the team's Process 1 / Process 2) and given the shape of Onshape's assembly BOM, so
// parseBom and the whole check read it as they read an assembly's.

import type { OnshapeBom, OnshapeBomHeader, OnshapeBomRow } from "./bom";
import type { ListedPart } from "./partsList";

// GET /metadata/d/…/e/<eid>/p: each part's properties.
export type StudioMetadata = { items?: { partId?: string; properties?: { name?: string; propertyId?: string; value?: unknown }[] }[] };

const QUANTITY = { id: "orbit:quantity", name: "Quantity" };

// `parts`: the Part Studio's parts list (body types), to leave out surfaces, wires and the flat
// patterns of sheet metal parts, as the 3D model does. A part it doesn't list is kept.
export function studioBomOf(meta: StudioMetadata, parts: ListedPart[], at: { did: string; eid: string; wvm: string; wvmid: string }): OnshapeBom {
  const listed = new Map(parts.map((p) => [p.partId, p]));
  const headers = new Map<string, OnshapeBomHeader>([[QUANTITY.id, QUANTITY]]);
  const rows: OnshapeBomRow[] = [];
  for (const item of meta.items ?? []) {
    if (!item.partId) continue;
    const part = listed.get(item.partId);
    if (part && (part.isFlattenedBody || (part.bodyType && part.bodyType !== "solid"))) continue;
    const values: Record<string, unknown> = { [QUANTITY.id]: 1 };
    for (const p of item.properties ?? []) {
      if (!p.name) continue;
      const id = p.propertyId || p.name;
      if (!headers.has(id)) headers.set(id, { id, name: p.name, propertyName: p.name });
      values[id] = p.value;
    }
    rows.push({ headerIdToValue: values, itemSource: { documentId: at.did, elementId: at.eid, partId: item.partId, wvmType: at.wvm, wvmId: at.wvmid } });
  }
  return { headers: [...headers.values()], rows };
}
