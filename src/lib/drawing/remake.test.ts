import { expect, it } from "vitest";
import type { DrawingEdits } from "@/db/schema";
import type { V3 } from "./brep";
import { pocketPlate } from "./fixtures/pocketPlate";
import { hub, sliced, steppedShaft } from "./fixtures/turned";
import { firstViews, mainAxes, sectionLook } from "./looks";
import { moveBody } from "./moved";
import { readPart } from "./read";
import { keepNewer, plainRev, remake, revWithViews } from "./remake";

const t: V3 = [30, 0, -4];
const shaft = steppedShaft();
const part = readPart(shaft.body)!;
const views = firstViews(part, shaft.body, shaft.mesh, "h1");
const sec = sectionLook(shaft.mesh, shaft.body, mainAxes(part)!, "horizontal", 6.35, "h1", views);
const edits: DrawingEdits = { extra: [...views, sec], checks: ["caliper", "tolerances"], tol: { "dim:step-d:1": [0.018, 0] } };

it("keeps the ticks and views of a part that only moved, under its new name", () => {
  const body = moveBody(shaft.body, t);
  const made = remake({ part, body: shaft.body, rev: "h1" }, { part: readPart(body)!, body, rev: "h2", mesh: null }, edits);
  expect(made.rev).toBe("h2");
  expect(made.edits.checks).toEqual(edits.checks);
  expect(made.edits.look).toBeUndefined();
  const s = made.edits.extra!.find((x) => x.sec)!;
  expect(s.sec!.rev).toBe("h2");
  expect(s.sec!.at - sec.sec!.at).toBeCloseTo(t[0] * s.dir[0] + t[1] * s.dir[1] + t[2] * s.dir[2]);
});

it("redraws the sections and other views of a changed part, and takes its hand ticks off", () => {
  const next = sliced([{ len: 12, d: 8 }, { len: 70, hex: 12.7 }, { len: 6, d: 12 }, { len: 10, d: 8 }], 4.32);
  const made = remake({ part, body: shaft.body, rev: "h1" }, { part: readPart(next.body)!, body: next.body, rev: "h2", mesh: next.mesh }, edits);
  expect(made.rev).toBe("h2");
  expect(made.edits.checks).toBeUndefined();
  expect(made.edits.tol).toEqual(edits.tol);
  expect(made.edits.extra!.map((x) => (x.sec ?? x.out)!.rev)).toEqual(["h2", "h2"]);
  expect(made.edits.extra!.find((x) => x.sec)!.sec!.w).toBeCloseTo(98);
});

it("stays out of date while a view on it is still the old one", () => {
  const next = sliced([{ len: 12, d: 8 }, { len: 70, hex: 12.7 }], 4.32);
  const made = remake({ part, body: shaft.body, rev: "h1" }, { part: readPart(next.body)!, body: next.body, rev: "h2" }, edits);
  expect(made.rev).not.toBe("h2");
  expect(plainRev(made.rev)).toBe("h2");
  const pic = [{ key: "addp", dir: [1, 1, 1] as V3, right: [1, -1, 0] as V3, pic: { w: 1, h: 1, rev: "h1" } }];
  expect(plainRev(revWithViews("h2", pic))).toBe("h2");
  expect(revWithViews("h2", pic)).not.toBe("h2");
  expect(revWithViews(revWithViews("h2", pic), [])).toBe("h2"); // the view taken off
  expect(revWithViews(null, pic)).toBeNull();
});

it("says when the sheet's sizes aren't the 3D model's", () => {
  const { body, mesh } = pocketPlate();
  const p = readPart(body)!;
  const now = { part: { ...p, thickness: 5 } as typeof p, body, rev: "h1", mesh };
  expect(remake({ part: p, body, rev: "h1" }, now, {}).part.sizesOff).toBe(true);
  expect(remake({ part: p, body, rev: "h1" }, { ...now, part: p }, {}).part.sizesOff).toBeUndefined();
});

it("a plate-like hub's old edits survive being read as turned", () => {
  const body = hub();
  const old = { ...readPart(pocketPlate().body)!, reader: 7 };
  const made = remake({ part: old, body: null, rev: "h1" }, { part: readPart(body)!, body, rev: "h2" }, { dims: [{ id: "d", a: { v: "front", p: [0, 0] }, b: { v: "front", p: [10, 0] }, dir: "h", off: 8, text: "10" }], added: [{ id: "n", text: "Deburr", at: [20, 20] }] });
  expect(made.edits.dims).toHaveLength(1);
  expect(made.edits.look).toEqual([{ id: "d", was: "10" }]);
  expect(made.edits.added).toHaveLength(1);
});

it("doesn't let an editor opened before put older views back", () => {
  const body = moveBody(shaft.body, t);
  const made = remake({ part, body: shaft.body, rev: "h1" }, { part: readPart(body)!, body, rev: "h2", mesh: null }, edits);
  const sent: DrawingEdits = { ...edits, text: { wall: "mine" } };
  const saved = keepNewer(made.rev, made.edits.extra, sent);
  expect(saved.extra).toEqual(made.edits.extra);
  expect(saved.text).toEqual({ wall: "mine" });
  // Nothing newer kept: as sent. A view taken off stays off.
  expect(keepNewer("h1", edits.extra, sent)).toBe(sent);
  expect(keepNewer(made.rev, made.edits.extra, { extra: [] }).extra).toEqual([]);
});
