import { describe, expect, it } from "vitest";
import { ALL_NEW, cleanGuide, flipScene, inTurn, marksOf, newShot, offsetAt, projector, sceneOf, shotsOf, stillKeys, type StepShot } from "./guide";
import { screwSize } from "./fastenerSize";

const still = (n: number) => `assembly-stills/00000000-0000-4000-8000-00000000000${n}.jpg`;
const shot = (o: Partial<StepShot>): StepShot => ({ ...newShot(null), ...o });
const move = (items: string[]) => ({ items, path: [[0, 0, 100]] as [number, number, number][], start: 0, end: 1, at: [[0, 0, 0]] as [number, number, number][] });

describe("a step's guide", () => {
  it("keeps what is one and leaves out the rest", () => {
    const g = cleanGuide({
      titleHe: " כותרת ",
      tools: ["4 mm hex key", "", "4 mm hex key", 5],
      shots: [{ id: "a", text: { en: "Slide it in", he: 3 }, camera: { target: [0, 0], dir: [0, 0, 1], half: 1, projection: "ortho" }, moves: [move(["k"]), { items: [], path: [] }], cut: { axis: "w", at: 1 }, imageKey: "backups/x.json", labels: [{ item: "k", at: [0, 0, 0], text: {} }] }],
      flip: { item: "k", axis: "q" },
    });
    expect(g).toMatchObject({ titleHe: "כותרת", tools: ["4 mm hex key"], flip: null });
    expect(g!.shots[0]).toMatchObject({ text: { en: "Slide it in", he: "" }, camera: null, cut: null, imageKey: null, labels: [], clear: [] });
    expect(g!.shots[0].moves).toHaveLength(1);
  });
  it("is nothing when it holds nothing", () => {
    expect(cleanGuide({ shots: [], tools: [" "], check: {} })).toBeNull();
    expect(cleanGuide("x")).toBeNull();
  });
  it("names each still once", () => {
    const guide = cleanGuide({ shots: [{ imageKey: still(1) }, { imageKey: still(2) }] });
    expect(stillKeys({ imageKey: still(1), guide })).toEqual([still(1), still(2)]);
  });
  it("shows a step without pictures as its one view", () => {
    expect(shotsOf({ id: "s", camera: null, imageKey: still(1), guide: null })).toMatchObject([{ id: "s", imageKey: still(1) }]);
  });
});

describe("what a picture draws", () => {
  const copies = ["old#1", "new#1", "new#2", "other#1"];
  it("leaves out parts of no step, and a part that slides in later", () => {
    const shots = [shot({ moves: [move(["new#1"])] }), shot({ moves: [move(["new#2"])], hidden: ["old"] })];
    const first = sceneOf(copies, ["old"], ["new"], shots, 0, "en");
    expect(first.hidden).toEqual(["new#2", "other#1"]);
    expect(first.moves[0].keys).toEqual(["new#1"]);
    expect(sceneOf(copies, ["old"], ["new"], shots, 1, "en").hidden).toEqual(["old#1", "other#1"]);
  });
  it("takes every part of the step, and the other language when one is missing", () => {
    const s = sceneOf(copies, [], ["new"], [shot({ moves: [move([ALL_NEW])], labels: [{ item: "new", at: [0, 0, 0], d: [0, 0], text: { en: "Hole", he: "" } }] })], 0, "he");
    expect(s.moves[0].keys).toEqual(["new#1", "new#2"]);
    expect(s.labels).toMatchObject([{ key: "new#1", text: "Hole", n: 0 }]);
  });
  it("shows as going in only what really moves, not a part laid on the bench", () => {
    const laid = { ...move(["new#1"]), path: [[0, 0, 1]] as [number, number, number][] };
    const plain = (moves: StepShot["moves"]) => sceneOf(copies, ["old"], ["new"], [shot({ moves })], 0, "en").plain;
    expect(plain([laid, move(["new#2"])])).toEqual(["new#1"]);
    expect(plain([move([ALL_NEW])])).toEqual([]);
    expect(plain([laid])).toEqual([]); // alone in its picture it is what the picture is about
  });
  it("shows only the turned part as the step's own in right and wrong", () => {
    const flip = { item: "new#2", axis: "z" as const, camera: null, cut: null, ok: { en: "", he: "" }, bad: { en: "", he: "" }, okKey: null, badKey: null };
    for (const wrong of [false, true]) expect(flipScene(copies, ["old"], ["new"], flip, wrong)).toMatchObject({ plain: ["new#1"], hidden: ["other#1"] });
    expect(flipScene(copies, ["old"], ["new"], { ...flip, item: "gone" }, true).plain).toEqual([]);
  });
  it("moves parts from their start to their place, one after the other", () => {
    const [a, b] = inTurn([move(["a"]), move(["b"])]);
    expect(offsetAt(a, 0)).toEqual([0, 0, 100]);
    expect(offsetAt(a, 0.5)).toEqual([0, 0, 0]);
    expect(offsetAt(b, 0.5)).toEqual([0, 0, 100]);
    expect(offsetAt(b, 1)).toEqual([0, 0, 0]);
  });
});

describe("labels and arrows on a still", () => {
  const cam = { target: [0, 0, 0] as [number, number, number], dir: [0, 0, 1] as [number, number, number], half: 0.1, projection: "ortho" as const };
  it("lands points where the camera sees them", () => {
    const p = projector(cam, 320, 200);
    expect(p([0, 0, 0])).toEqual([160, 100]);
    expect(p([100, 0, 0])![0]).toBeCloseTo(260); // Onshape's X to the right
    expect(p([0, 0, 100])![1]).toBeCloseTo(0); // its Z up
  });
  it("draws the way in until the part is there, and keeps tags inside and apart", () => {
    const l = { item: "a", at: [0, 0, 0] as [number, number, number], d: [900, 0] as [number, number], text: { en: "Hole", he: "" } };
    const s = sceneOf(["a#1"], [], ["a"], [shot({ moves: [move(["a"])], labels: [l, l] })], 0, "en");
    const marks = (t: number) => marksOf(s, t, projector(cam, 320, 200), 320, 200, 14, () => 40);
    expect(marks(0).arrows).toHaveLength(1);
    expect(marks(1).arrows).toHaveLength(0);
    const [a, b] = marks(1).labels;
    expect(a.bx + a.bw).toBeLessThanOrEqual(320);
    expect(b.by).toBeGreaterThanOrEqual(a.by + a.bh);
  });
});

it("reads a screw's real size from its name", () => {
  expect(screwSize("#10-32 x 0.5 in SHCS")).toMatchObject({ d: 4.83, length: 12.7 });
  expect(screwSize("M5x20 button head screw")).toMatchObject({ d: 5, length: 20, head: "button" });
  expect(screwSize("1/2 in hex bearing")).toBeNull();
});
