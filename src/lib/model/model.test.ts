import { expect, it } from "vitest";
import { flattenAssembly, partKey, sharedNames, type Placement } from "./assembly";
import { meshRev } from "./meshRev";
import { byPaint, decodeMeshes, encodeMeshes, meshesFromTessellation, takePaint } from "./mesh";

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const moved = [1, 0, 0, 0.1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

it("flattens nested subassemblies to one placement per visible part", () => {
  const placements = flattenAssembly({
    rootAssembly: {
      instances: [
        { id: "A", type: "Part", documentId: "d1", documentMicroversion: "m1", elementId: "e1", partId: "JHD" },
        { id: "B", type: "Assembly", documentId: "d1", documentMicroversion: "m1", elementId: "asm2" },
        { id: "C", type: "Part", documentId: "d1", elementId: "e1", partId: "JKD", suppressed: true },
      ],
      occurrences: [
        { path: ["A"], transform: I },
        { path: ["B"], transform: I },
        { path: ["B", "X"], transform: moved },
        { path: ["B", "Y"], transform: moved, hidden: true },
        { path: ["C"], transform: I },
      ],
    },
    subAssemblies: [
      {
        documentId: "d1",
        elementId: "asm2",
        documentMicroversion: "m1",
        instances: [
          { id: "X", type: "Part", documentId: "d9", documentVersion: "v9", elementId: "e9", partId: "JFD", configuration: "Length%3D2" },
          { id: "Y", type: "Part", documentId: "d9", elementId: "e9", partId: "JFH" },
        ],
      },
    ],
  });
  expect(placements).toEqual([
    { studio: { did: "d1", eid: "e1", microversion: "m1" }, partId: "JHD", transform: I, path: ["A"] },
    { studio: { did: "d9", eid: "e9", version: "v9", configuration: "Length%3D2" }, partId: "JFD", transform: moved, path: ["B", "X"] },
  ]);
  expect(partKey("d9", "e9", "JFD")).toBe("d9:e9:JFD");
});

it("turns tessellated faces into meshes that survive the binary file", () => {
  const tri = (z: number) => ({ vertices: [[0, 0, z], [1, 0, z], [0, 1, z]] });
  const meshes = meshesFromTessellation([
    { id: "JHD", faces: [{ facets: [tri(0), { vertices: [[1, 0, 0], [1, 1, 0], [0, 1, 0]] }] }, { facets: [tri(1)] }] },
    { id: "JKD", facetPoints: [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, { x: 0, y: 2, z: 0 }], faces: [{ facets: [{ indices: [0, 1, 2] }] }] },
    { id: "EMPTY", faces: [] },
  ]);
  expect(meshes.map((m) => [m.partId, m.positions.length / 3, m.indices.length])).toEqual([
    ["JHD", 7, 9], // 4 shared in face 1, 3 in face 2
    ["JKD", 3, 3],
  ]);
  const back = decodeMeshes(encodeMeshes(meshes).slice().buffer);
  expect(back.map((m) => m.partId)).toEqual(["JHD", "JKD"]);
  expect([...back[1].positions]).toEqual([0, 0, 0, 2, 0, 0, 0, 2, 0]);
  expect([...back[0].indices]).toEqual([...meshes[0].indices]);
});

it("keeps Onshape's appearance, opacity included", () => {
  const facets = [{ vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] }];
  const meshes = meshesFromTessellation([
    { id: "A", faces: [{ facets }], appearance: { color: [255, 0, 51], opacity: 128 } },
    { id: "B", faces: [{ facets }] },
  ]);
  const back = decodeMeshes(encodeMeshes(meshes).slice().buffer);
  expect(back[0].appearance?.color).toEqual([1, 0, 0.2]);
  expect(back[0].appearance?.opacity).toBeCloseTo(0.5, 2);
  expect(back[1].appearance).toBeUndefined();
});

it("reads Onshape colours in any shape and never fails the export over one", () => {
  const facets = [{ vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] }];
  const looks = [{ color: { red: 255, green: 0, blue: 0 } }, { color: "#00ff00" }, { color: 0x0000ff, opacity: 255 }, { color: "nonsense" }];
  const meshes = meshesFromTessellation(looks.map((appearance, i) => ({ id: `P${i}`, faces: [{ facets }], appearance })));
  expect(meshes.map((m) => m.appearance?.color)).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1], undefined]);
});

it("reads Onshape's Base64 face colours and falls back to the Part Studio's appearances", () => {
  const facets = [{ vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] }];
  const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes));
  const floats = btoa(String.fromCharCode(...new Uint8Array(new Float64Array([0, 0, 1, 0.5]).buffer)));
  const meshes = meshesFromTessellation(
    [
      { id: "A", faces: [{ facets, color: b64([255, 0, 0, 255]) }] },
      { id: "B", faces: [{ facets, color: floats }] },
      { id: "C", faces: [{ facets }] },
    ],
    new Map([["C", { color: [0, 1, 0] as [number, number, number], opacity: 1 }]]),
  );
  expect(meshes.map((m) => m.appearance)).toEqual([
    { color: [1, 0, 0], opacity: 1 },
    { color: [0, 0, 1], opacity: 0.5 },
    { color: [0, 1, 0], opacity: 1 },
  ]);
});

it("finds a part used at two lengths under one name, not one whose names tell them apart", () => {
  const at = (partId: string, name: string, configuration?: string) => ({ studio: { did: "d", eid: "e", ...(configuration ? { configuration } : {}) }, partId, name, transform: [], path: [] }) as Placement;
  expect(sharedNames([at("A", "Hex shaft", "L=300"), at("A", "Hex shaft", "L=520"), at("B", "Screw 10mm", "L=10"), at("B", "Screw 20mm", "L=20"), at("C", "Plate"), at("C", "Plate")])).toEqual(["Hex shaft"]);
});

it("keeps faces painted another colour, and a kept file learns them without its shape changing", async () => {
  const tri = (z: number) => [{ vertices: [[0, 0, z], [1, 0, z], [0, 1, z]] }];
  const DARK = { color: "Pjk5", opacity: 255 }; // 62, 57, 57: three bytes, as Onshape sends them
  const roller = { id: "R", appearance: { color: "zL/p", opacity: 255 }, faces: [{ facets: tri(0) }, { facets: tri(1), appearance: DARK }, { facets: tri(2), appearance: DARK }, { facets: tri(3), appearance: { color: "zL/p" } }] };
  const [m] = meshesFromTessellation([roller]);
  expect(m.appearance?.color.map((x) => Math.round(x * 255))).toEqual([204, 191, 233]);
  expect(m.paint).toEqual([{ from: 3, count: 6, color: [62 / 255, 57 / 255, 57 / 255] }]);
  const [plain] = meshesFromTessellation([{ ...roller, faces: roller.faces.map(({ facets }) => ({ facets })) }]);
  const file = (x: typeof m) => decodeMeshes(encodeMeshes([plain, x]).slice().buffer);
  expect(file(m)[0].paint).toBeUndefined();
  expect(file(m)[1]).toEqual(m);

  const kept = file(plain).slice(1);
  expect(takePaint(kept, [m])).toBe(1);
  expect(kept[0].paint).toEqual(m.paint);
  expect(await meshRev(kept)).toBe(await meshRev([plain])); // the same picture name: drawings and locks stay
  const [moved] = meshesFromTessellation([{ ...roller, faces: roller.faces.map((f) => ({ ...f, facets: tri(5) })) }]);
  expect(takePaint([plain], [moved])).toBe(0);

  const cut = byPaint(m);
  expect([...cut.own]).toEqual([0, 1, 2, 9, 10, 11]);
  expect(cut.painted.map((p) => [p.indices.length, p.positions[2], p.positions[11]])).toEqual([[6, 1, 2]]);
});
