import { describe, expect, it } from "vitest";
import { parseBom } from "./bom";
import { studioBomOf, type StudioMetadata } from "./studioBom";

const at = { did: "doc", eid: "ps", wvm: "w", wvmid: "ws" };
const props = (name: string, extra: { name: string; value: unknown; propertyId?: string }[] = []) => [
  { name: "Name", propertyId: "57f3fb8efa3416c06701d60d", value: name },
  { name: "Part number", propertyId: "57f3fb8efa3416c06701d60f", value: "" },
  ...extra,
];

describe("studioBomOf", () => {
  it("reads every solid part once, with its properties, as parseBom reads an assembly BOM", () => {
    const meta: StudioMetadata = {
      items: [
        { partId: "JHD", properties: props("Plate", [{ name: "Material", propertyId: "57f3fb8efa3416c06701d615", value: { displayName: "Aluminum - 6061" } }, { name: "Description", value: "side plate" }]) },
        { partId: "JHH", properties: props("Spacer", [{ name: "Process 1", value: "Lathe" }]) },
        { partId: "JHL", properties: props("Plate flat") },
        { partId: "JHP", properties: props("Surface 1") },
        { partId: "JHT", properties: props("Unlisted") },
      ],
    };
    const parts = [
      { partId: "JHD", bodyType: "solid" },
      { partId: "JHH", bodyType: "solid" },
      { partId: "JHL", bodyType: "solid", isFlattenedBody: true },
      { partId: "JHP", bodyType: "sheet" },
    ];
    const { rows } = parseBom(studioBomOf(meta, parts, at));
    expect(rows.map((r) => r.onshapeName)).toEqual(["Plate", "Spacer", "Unlisted"]);
    const plate = rows[0];
    expect(plate).toMatchObject({ sourceDid: "doc", sourceEid: "ps", sourceWvm: "w", sourceWid: "ws", onshapePartId: "JHD", quantity: 1, onshapeMaterial: "Aluminum - 6061", description: "side plate", partNumber: null });
    expect(rows[1].quantity).toBe(1);
  });

  it("skips items with no part id and copes with an empty answer", () => {
    expect(parseBom(studioBomOf({}, [], at)).rows).toEqual([]);
    expect(parseBom(studioBomOf({ items: [{ properties: props("Ghost") }] }, [], at)).rows).toEqual([]);
  });
});
