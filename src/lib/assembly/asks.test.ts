import { describe, expect, it } from "vitest";
import { askedOf, changedShots } from "./asks";
import { changesOf, drawnOf, type Piece } from "./drawn";
import { emptyGuide, newShot, type StepGuide } from "./guide";

const step = (guide: StepGuide | null) => ({ id: "s", camera: null, imageKey: null, guide });

describe("what a builder asks", () => {
  it("counts what was asked about one picture", () => {
    const a = (shot: string, kind: "see" | "fit", by: string) => ({ shot, kind, by, member: by });
    const list = askedOf([a("1", "fit", "Ido"), a("1", "see", "Noa"), a("1", "see", "Dan"), a("2", "see", "Gal")], "1");
    expect(list).toEqual([{ kind: "see", n: 2, by: ["Noa", "Dan"] }, { kind: "fit", n: 1, by: ["Ido"] }]);
    expect(askedOf(undefined, "1")).toEqual([]);
  });

  it("is answered once the picture says or shows something else, not by its still drawn again", () => {
    const [x, y] = [newShot(null), newShot(null)];
    const was = { ...emptyGuide(), shots: [x, y] };
    expect(changedShots(step(was), step({ ...was, shots: [{ ...x, imageKey: "k", look: 2, sig: "a" }, y] }))).toEqual([]);
    expect(changedShots(step(was), step({ ...was, shots: [x, { ...y, text: { en: "From below", he: "" } }] }))).toEqual([y.id]);
    expect(changedShots(step(was), step({ ...was, shots: [y] }))).toEqual([x.id]);
    expect(changedShots(step(null), step(was))).toEqual(["s"]); // it had no pictures, only its own view
  });
});

describe("what CAD changed since the pictures", () => {
  const at = (x: number, turn = false): number[] => (turn ? [0, -1, 0, x, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] : [1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const box = [0, 0, 0, 0.1, 0.05, 0.006];
  const piece = (k: string, o: string, x = 0, more: Partial<Piece> & { turn?: boolean } = {}): Piece => ({ k, o, t: at(x, more.turn), box, ...more });
  const drawn = (pieces: Piece[], items = ["a", "b", "c", "d"], sig = "1") => drawnOf(items, pieces, () => sig);
  const base = [piece("a", "1"), piece("a", "2", 0.2), piece("b", "1", 0.3), piece("c", "1", 0.4), piece("d", "1", 0.5)];
  const how = (now: Piece[], sig = "1") => changesOf([{ id: "s", was: drawn(base), now: drawn(now, undefined, sig) }]).get("s") ?? [];

  it("says nothing when nothing changed, whatever order the copies come in", () => {
    expect(how([...base].reverse())).toEqual([]);
  });
  it("names a part that moved or turned in place, one that changed shape, and one that left", () => {
    expect(how([base[0], piece("a", "2", 0.205), ...base.slice(2)])).toEqual([{ item: "a", how: "moved" }]);
    expect(how([...base.slice(0, 2), piece("b", "1", 0.3, { turn: true }), ...base.slice(3)])).toEqual([{ item: "b", how: "moved" }]);
    expect(how([...base.slice(0, 2), piece("b", "1", 0.3, { box: [0, 0, 0, 0.1, 0.05, 0.008] }), ...base.slice(3)])).toEqual([{ item: "b", how: "shape" }]);
    expect(how(base.slice(1))).toEqual([{ item: "a", how: "amount" }]);
    expect(how(base.slice(0, 4))).toEqual([{ item: "d", how: "gone" }]);
    expect(how(base, "2")).toHaveLength(4); // the same size, other holes
  });
  it("lets a system move whole, and a part inside its own Part Studio count as moved", () => {
    expect(how(base.map((p) => ({ ...p, t: [...p.t.slice(0, 3), p.t[3] + 0.01, ...p.t.slice(4)] })))).toEqual([]);
    expect(how([...base.slice(0, 4), { ...base[4], box: box.map((v) => v + 0.02) }])).toEqual([{ item: "d", how: "moved" }]);
  });
  it("never takes a few parts that moved for the whole system", () => {
    const two = base.slice(3);
    const moved = [two[0], piece("d", "1", 0.52)];
    expect(changesOf([{ id: "s", was: drawn(two), now: drawn(moved) }]).get("s")).toEqual([{ item: "d", how: "moved" }]);
  });
  it("keeps one copy by itself, and leaves out what isn't in the 3D", () => {
    expect(drawn(base, ["a#2", "id:x"])).toMatchObject({ "a#2": { n: 1, size: [6, 50, 100] } });
    expect(Object.keys(drawn(base, ["a#2", "id:x"]))).toEqual(["a#2"]);
  });
});
