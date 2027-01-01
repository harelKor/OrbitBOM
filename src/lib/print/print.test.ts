import { describe, expect, it } from "vitest";
import { BAMBU_PRINTERS } from "@/config/printPlates";
import { batchPrinters } from "@/config/machines";
import { bambuProject, plateOrigin } from "./bambu3mf";
import { baseMaterial, lay, makePlates, plateParts, type PlatePart } from "./plates";
import { sidesOf } from "./side";
import { at, readStl, writeStl, type Tris } from "./stl";
import { block, join, ring } from "./samples";

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const buffer = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
const part = (over: Partial<PlatePart> & { mesh: Tris }): PlatePart => ({ id: "a", name: "Part", quantity: 1, material: "PLA", ...over });
const plates = (parts: PlatePart[], printer: string | null) => makePlates(parts.map((p) => lay(p, !printer)!), printer ? BAMBU_PRINTERS[printer] : null);

describe("STL", () => {
  it("comes back the same, its corners joined", () => {
    const back = readStl(buffer(writeStl([{ mesh: block(10, 20, 30), m: I }])));
    expect(back.positions.length / 3).toBe(8);
    expect(back.indices.length / 3).toBe(12);
  });
  it("refuses what isn't one", () => expect(() => readStl(new ArrayBuffer(20))).toThrow("binary STL"));
});

describe("the side down", () => {
  it("lays a plate flat", () => expect(sidesOf(block(90, 5, 60), 0.87)[0]).toMatchObject({ height: 5, support: 0 }));
  it("puts a flange on the bed, not the thin end it would hang from", () => {
    const flanged = join(block(60, 60, 5), block(20, 20, 30, 20, 20, 5));
    const sides = sidesOf(flanged, 0.87);
    expect(sides[0].down[2]).toBeCloseTo(-1);
    expect(sides[0].support).toBeLessThan(sides.find((s) => s.down[2] > 0.9)!.support);
  });
  it("keeps the side a member picked", () => expect(lay(part({ mesh: block(90, 5, 60), down: [-1, 0, 0] }), false)!.height).toBeCloseTo(90));
});

describe("plates", () => {
  it("knows every printer a pack can be linked to", () => expect(Object.keys(BAMBU_PRINTERS).sort()).toEqual(batchPrinters("3d-bambu").map((p) => p.id).sort()));

  it("lays every copy on its bed, none over another's box", () => {
    const { plates: made, left } = plates([part({ mesh: block(60, 40, 10), quantity: 30 })], "a1-mini");
    expect(left).toEqual([]);
    expect(made.length).toBeGreaterThan(1);
    expect(made.flatMap(plateParts).reduce((n, p) => n + p.count, 0)).toBe(30);
    for (const plate of made) {
      const boxes = plate.copies.map((c) => {
        const [xs, ys] = [0, 1].map((k) => c.outline.map((p) => p[k]));
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      });
      for (const b of boxes) expect(b[0] >= 0 && b[1] >= 0 && b[2] <= 180 && b[3] <= 180).toBe(true);
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]).toBe(true)));
    }
  });

  it("gives each material its own plates, and says what a printer can't print", () => {
    const parts = [part({ mesh: block(20, 20, 5) }), part({ id: "b", mesh: block(20, 20, 5), material: "PA-612 Black" })];
    expect(plates(parts, "h2d").plates.map((p) => p.material)).toEqual(["PLA", "PA612"]);
    expect(plates(parts, "p2s").left).toEqual([{ partId: "b", why: "Bambu Studio has no PA612 profile for the P2S" }]);
  });

  it("says what doesn't fit", () => {
    expect(plates([part({ mesh: block(200, 30, 10) })], "a1-mini").left[0].why).toBe("Too big for the A1 mini");
    expect(plates([part({ mesh: block(20, 20, 170), down: [0, 0, -1] })], null).left[0].why).toBe("Too tall for the Markforged");
  });

  it("keeps the H2D's parts where both nozzles reach", () => {
    const [plate] = plates([part({ mesh: block(60, 60, 5), quantity: 20 })], "h2d").plates;
    const xs = plate.copies.flatMap((c) => c.outline.map((p) => p[0]));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(25);
    expect(Math.max(...xs)).toBeLessThanOrEqual(325);
  });

  it("puts the Markforged's pulleys on a plate of their own", () => {
    const made = plates([part({ mesh: block(20, 20, 5) }), part({ id: "b", name: "36T HTD pulley", mesh: ring(18, 5, 12) })], null).plates;
    expect(made.map((p) => p.pulleys)).toEqual([false, true]);
  });

  it("reads the base out of a material's name", () => expect(["PA-612 Black", "PLA High", "Onyx", "Nylon SLS", null].map(baseMaterial)).toEqual(["PA612", "PLA", "ONYX", null, null]));
});

describe("the Bambu Studio project", () => {
  const parts = [part({ name: 'Hub <5"> & cap', mesh: join(block(60, 40, 5), block(10, 10, 20, 0, 0, 5)), quantity: 40, high: true }), part({ id: "b", mesh: ring(20, 8, 10), material: "PA612" })];
  const made = plates(parts, "h2d");
  const files = new Map(bambuProject(parts, made.plates, BAMBU_PRINTERS.h2d));
  const project = JSON.parse(files.get("Metadata/project_settings.config")!);

  it("names the printer, its profiles and only what we change", () => {
    expect(project).toMatchObject({ printer_settings_id: "Bambu Lab H2D 0.4 nozzle", filament_settings_id: ["Bambu PLA Basic @BBL H2D", "Fiberon PA612-CF @BBL H2D"], support_type: "tree(auto)", wall_loops: "6" });
    expect(project.different_settings_to_system).toHaveLength(4);
    // Any shorter and Bambu Studio drops the second filament for plain PLA.
    for (const k of ["filament_diameter", "filament_colour"]) expect(project[k]).toHaveLength(2);
    project.different_settings_to_system[0].split(";").forEach((k: string) => expect(project[k]).toBeDefined());
  });

  it("lists every copy on its plate", () => {
    const settings = files.get("Metadata/model_settings.config")!;
    expect(settings.match(/<model_instance>/g)).toHaveLength(41);
    expect(settings.match(/<plate>/g)).toHaveLength(made.plates.length);
    expect(settings).toContain('value="Hub &#60;5&#34;&#62; &#38; cap"');
    expect(settings).toContain('key="sparse_infill_density" value="60%"');
  });

  // The file's own mesh and transforms put each copy exactly where the plate shows it.
  it("puts each copy where its plate shows it", () => {
    const verts = [...files.get("3D/Objects/parts.model")!.split("</object>")[0].matchAll(/<vertex x="(.*?)" y="(.*?)" z="(.*?)"/g)].map((m) => m.slice(1, 4).map(Number));
    const items = [...files.get("3D/3dmodel.model")!.matchAll(/<item objectid="2" transform="(.*?)"/g)].map((m) => m[1].split(" ").map(Number));
    const copies = made.plates.flatMap((p, i) => p.copies.filter((c) => c.partId === "a").map((c) => ({ c, o: plateOrigin(i, made.plates.length, BAMBU_PRINTERS.h2d.bed) })));
    expect(items).toHaveLength(copies.length);
    const P = parts[0].mesh.positions;
    items.forEach((t, k) => {
      const { c, o } = copies[k];
      verts.forEach(([x, y, z], i) => {
        const got = [0, 1, 2].map((a) => x * t[a] + y * t[3 + a] + z * t[6 + a] + t[9 + a]);
        const want = at(c.m, P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
        expect(got[0]).toBeCloseTo(want[0] + o[0], 1);
        expect(got[1]).toBeCloseTo(want[1] + o[1], 1);
        expect(got[2]).toBeCloseTo(want[2], 1);
      });
      expect(Math.min(...verts.map(([x, y, z]) => x * t[2] + y * t[5] + z * t[8] + t[11]))).toBeCloseTo(0, 2);
    });
  });
});
