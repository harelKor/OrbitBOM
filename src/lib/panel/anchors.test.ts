import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { meshesFromTessellation } from "@/lib/model/mesh";
import { topology } from "@/lib/model/topology";
import { cleanAnchor, findAnchor, sigOf } from "@/lib/reviews/anchor";
import { EDGES, entitiesOf, isHole, kindOf, NO_NUMBER, numberOf, readShape, sigFor, sizeText, TESS, type Entity } from "./anchors";

// A disc Ø60 with a Ø7.2 hole, 6 thick, as Onshape answers about it.
const disc = JSON.parse(readFileSync("src/lib/panel/fixtures/disc.json", "utf8"));
const s = readShape(disc.faces, disc.edges)!;

// A plate x × y × 6 mm with its corners' ids, in Onshape's form.
type P = [number, number, number];
const vec = (p: P) => ({ x: p[0] / 1000, y: p[1] / 1000, z: p[2] / 1000 });
function plate(x: number, y: number, splitFront = false) {
  const c: Record<string, P> = { a: [0, 0, 0], b: [x, 0, 0], c: [x, y, 0], d: [0, y, 0], e: [0, 0, 6], f: [x, 0, 6], g: [x, y, 6], h: [0, y, 6] };
  const faces = Object.entries({ bottom: "adcb", top: "efgh", front: "abfe", right: "bcgf", back: "cdhg", left: "daeh" }).map(([id, q]) => ({
    id,
    facets: [[0, 1, 2], [0, 2, 3]].map((t) => ({ vertices: t.map((i) => vec(c[q[i]])) })),
  }));
  const line = (id: string, a: P, b: P) => ({ id, vertices: [vec(a), vec(b)] });
  const edges = ["ab", "bc", "cd", "da", "ef", "fg", "gh", "he", "ae", "bf", "cg", "dh"].flatMap((id) =>
    splitFront && id === "ef" ? [line("ef1", c.e, [x / 2, 0, 6]), line("ef2", [x / 2, 0, 6], c.f)] : [line(id, c[id[0]], c[id[1]])],
  );
  return readShape({ bodies: [{ id: "p", faces }] }, { bodies: [{ id: "p", edges }] }, { bodies: [{ vertices: Object.entries(c).map(([id, p]) => ({ id, point: vec(p) })) }] })!;
}

describe("Onshape's faces, edges and corners as a comment's links", () => {
  it("reads the part as the kept models are read", () => {
    expect(readFileSync("src/lib/model/build.ts", "utf8")).toContain(`TESS_QUERY = "${TESS}`);
    expect(TESS.startsWith(EDGES)).toBe(true);
  });

  it("gives every face and edge the look the CAD page's own mesh gives it, and finds the same one back", () => {
    const [m] = meshesFromTessellation(disc.faces);
    const t = topology(m.positions, m.indices);
    const all: [Entity, string][] = [...disc.faces.bodies[0].faces.map((f: { id: string }) => ["face", f.id]), ...s.edges.map((e) => ["edge", e.id])];
    expect(all).toHaveLength(8);
    for (const [kind, id] of all) {
      const sig = sigFor(s, kind, id)!;
      const n = findAnchor(t, m.positions, m.indices, { kind: kindOf(kind), n: NO_NUMBER, sig });
      expect(sigOf(t, m.positions, m.indices, kindOf(kind), n)).toEqual(sig);
      expect(entitiesOf(s, { kind: kindOf(kind), sig })!.ids).toEqual([id]);
    }
  });

  it("says what was picked", () => {
    const names = s.edges.map((e) => {
      const n = numberOf(s, "edge", e.id);
      return sizeText(sigFor(s, "edge", e.id)!, "edge", isHole(s, "edge", n));
    });
    expect(names.sort()).toEqual(["Edge Ø60", "Edge Ø60", "Hole Ø7.2", "Hole Ø7.2"]);
    const walls = s.faceIds.map((id, n) => sizeText(sigFor(s, "face", id)!, "face", isHole(s, "face", n)));
    expect(walls.sort()).toEqual(["Flat face", "Flat face", "Hole Ø7.2", "Round face Ø60"]);
    expect(sizeText(sigFor(plate(100, 40), "edge", "ab")!, "edge")).toBe("Edge 100 mm");
  });

  it("finds a corner by its id, or by the point pressed", () => {
    const p = plate(100, 40);
    const sig = sigFor(p, "vertex", "g")!;
    expect(sig.c).toEqual([100, 40, 6]);
    expect(sigFor(p, "vertex", "unknown", [100, 40, 6])).toEqual(sig);
    expect(entitiesOf(p, { kind: "point", sig })!.ids).toEqual(["g"]);
    expect(sigFor(p, "vertex", "unknown", [50, 40, 6])).toBeNull();
  });

  it("picks both halves of an edge Onshape splits and the mesh doesn't", () => {
    const p = plate(100, 40, true);
    const sig = sigFor(p, "edge", "ef2")!;
    expect(sig.s).toBe(100);
    expect(entitiesOf(p, { kind: "edge", sig })!.ids).toEqual(["ef1", "ef2"]);
  });

  it("follows an edge that moved a little, and says when it's gone", () => {
    const sig = sigFor(plate(100, 40), "edge", "bc")!;
    const now = entitiesOf(plate(104, 40), { kind: "edge", sig })!;
    expect(now.ids).toEqual(["bc"]);
    expect(now.moved).toBeCloseTo(4);
    expect(entitiesOf(plate(300, 200), { kind: "edge", sig })).toBeNull();
  });

  it("is kept by the server as it is", () => {
    const sig = sigFor(s, "edge", s.edges[0].id)!;
    expect(cleanAnchor({ key: "d:e:JHD", kind: "edge", n: NO_NUMBER, sig, at: sig.c })).toEqual({ key: "d:e:JHD", kind: "edge", n: NO_NUMBER, sig, at: sig.c });
  });
});
