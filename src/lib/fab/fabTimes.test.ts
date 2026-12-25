import { describe, expect, it } from "vitest";
import type { StatusInput } from "@/lib/status";
import { atMachine, runStep, shopDay, type AtMachine } from "./batchRun";
import { plateCut } from "./cut";
import { judge, minutesFor, rateOf, type TimedBatch } from "./estimate";
import { gcodeTime } from "./gcodeTime";
import type { Pt } from "./layout";

const part = (p: Partial<StatusInput>): StatusInput => ({ classification: "inhouse", quantity: 2, designState: null, process1: "cnc", doneProcess1: 0, addedProcesses: [], qaHeld: false, cotsQa: false, ...p });

describe("where a part is at its batch's machine", () => {
  const at = (p: Partial<StatusInput>, m = "cnc") => atMachine(part(p), m);
  it("waits with G-code ready, is made once off the machine", () => {
    expect(at({ designState: "Released" }).at).toBe("waiting");
    expect(at({ designState: "Gcoded" }).at).toBe("waiting");
    expect(at({ designState: "In Process 1" })).toEqual({ at: "making", counted: false });
    expect(at({ doneProcess1: 1 })).toEqual({ at: "making", counted: true });
    expect(at({ doneProcess1: 2 }).at).toBe("made");
    expect(at({ designState: "Post Processing" }).at).toBe("made");
    expect(at({ designState: "In Stock" }).at).toBe("made");
    expect(at({ designState: "Reproduction" }).at).toBe("waiting");
  });
  it("follows the batch's own process", () => {
    const next = { machine: "cnc", done: 0, qa: false };
    expect(at({ process1: "laser", doneProcess1: 2, addedProcesses: [next] }, "laser").at).toBe("made");
    expect(at({ process1: "laser", doneProcess1: 2, addedProcesses: [next] }).at).toBe("waiting");
    expect(at({ process1: "laser", designState: "In Process 2", addedProcesses: [next] }).at).toBe("making");
    expect(at({ process1: "laser", doneProcess1: 1, addedProcesses: [next] }).at).toBe("waiting");
  });
});

describe("a batch's clock", () => {
  const w: AtMachine = { at: "waiting", counted: false };
  const m: AtMachine = { at: "making", counted: false };
  const c: AtMachine = { at: "making", counted: true };
  const d: AtMachine = { at: "made", counted: true };
  const t = (s: string) => new Date(`2027-01-20T${s}:00+02:00`);
  const run = { startedAt: t("10:00"), finishedAt: null };
  it("starts, finishes and forgets", () => {
    expect(runStep([w, w], [m, w], null, t("10:00"))).toBe("start");
    expect(runStep([w, w], [c, w], null, t("10:00"))).toBeNull(); // the first piece's time is unknown
    expect(runStep([c, w], [c, m], null, t("10:00"))).toBeNull();
    expect(runStep([m, d], [d, d], run, t("11:00"))).toBe("finish");
    expect(runStep([m, m], [d, m], run, t("11:00"))).toBeNull();
    expect(runStep([m, m], [w, w], run, t("10:01"))).toBe("forget");
  });
  it("runs on after a mis-tap the same day, not after QA another day", () => {
    const done = { startedAt: t("10:00"), finishedAt: t("12:00") };
    expect(runStep([d, d], [w, d], done, t("12:05"))).toBe("resume");
    expect(runStep([d, d], [w, d], done, new Date("2027-01-21T12:00:00+02:00"))).toBeNull();
    expect(runStep([d, d], [d, d], done, t("12:05"))).toBeNull();
  });
  it("a working day turns at 05:00", () => {
    expect(shopDay(new Date("2027-01-21T01:30:00+02:00"))).toBe("2027-01-20");
    expect(shopDay(new Date("2027-01-21T08:00:00+02:00"))).toBe("2027-01-21");
  });
});

describe("the estimate", () => {
  // The plan's worked example: 6 mm plate, [day, minutes, metres].
  const batch = (day: number, minutes: number, m: number, over: Partial<TimedBatch> = {}): TimedBatch => {
    const startedAt = new Date(`2027-01-${day}T10:00:00+02:00`);
    return { id: `b${day}`, machine: "cnc", startedAt, finishedAt: new Date(startedAt.getTime() + minutes * 60_000), minutes: null, leftOut: false, work: { unit: "cut", amount: m * 6 }, ...over };
  };
  const five = [batch(11, 70, 14), batch(12, 95, 16), batch(13, 48, 12), batch(14, 130, 20), batch(15, 66, 15)];
  const hours = (list: TimedBatch[]) => {
    const m = minutesFor(rateOf(judge(list), "cnc", "cut")!, 62 * 6);
    return [m.low, m.middle, m.high].map((x) => Math.round(x / 6) / 10);
  };
  it("gives the plan's range, and a finish forgotten for hours doesn't move it", () => {
    expect(hours(five)).toEqual([4.1, 5.2, 6.7]);
    const forgot = rateOf(judge([...five, batch(16, 600, 14)]), "cnc", "cut")!;
    expect(forgot).toMatchObject({ batches: 5, farOff: ["b16"], enough: true });
    expect(hours([...five, batch(16, 600, 14)])).toEqual([4.1, 5.2, 6.7]);
  });
  it("isn't enough with four", () => {
    expect(rateOf(judge(five.slice(1)), "cnc", "cut")!.enough).toBe(false);
    expect(rateOf([], "cnc", "cut")).toBeNull();
  });
  it("says why a batch isn't learned from", () => {
    const why = (b: TimedBatch) => judge([b])[0].why;
    expect(why(batch(11, 60, 10))).toBeNull();
    expect(why(batch(11, 60 * 22, 10))).toBe("finished on another day");
    expect(why(batch(11, 1, 10))).toBe("started and finished within 2 minutes");
    expect(why(batch(11, 60, 10, { work: null }))).toBe("its parts couldn't be measured");
    expect(why(batch(11, 60, 10, { startedAt: new Date("2026-12-20T10:00:00Z") }))).toBe("before kickoff (test data)");
    expect(why(batch(11, 60, 10, { finishedAt: null }))).toBe("not finished");
    expect(why(batch(11, 60 * 22, 10, { minutes: 80 }))).toBeNull(); // someone gave the real time
  });
  it("stops at the next batch's start where the shop has one machine", () => {
    const next = { ...batch(11, 60, 10), id: "next", startedAt: new Date("2027-01-11T11:30:00+02:00"), finishedAt: null };
    expect(judge([batch(11, 60 * 22, 10), next])[0]).toMatchObject({ took: 90, cutShort: true, why: null });
    const lathe = [batch(11, 200, 10), next].map((b) => ({ ...b, machine: "lathe" }));
    expect(judge(lathe)[0]).toMatchObject({ took: 200, cutShort: false });
  });
});

it("measures a plate's cut, holes and pockets", () => {
  const circle = (r: number, x: number): Pt[] => Array.from({ length: 64 }, (_, i) => [x + r * Math.cos((i / 64) * 2 * Math.PI), 25 + r * Math.sin((i / 64) * 2 * Math.PI)]);
  const slot: Pt[] = [[70, 20], [90, 20], [90, 30], [70, 30]];
  const flat = { w: 100, h: 50, thickness: 6, outline: [[0, 0], [100, 0], [100, 50], [0, 50]] as Pt[], holes: [circle(2.5, 20), circle(2.5, 40), slot], flatten: [], plate: true, down: [0, 0, -1] as [number, number, number] };
  const cm3 = ((5000 - 2 * Math.PI * 6.25 - 200) * 6) / 1000;
  expect(plateCut(flat, cm3)).toMatchObject({ t: 6, holes: [[5, 2]], cutouts: 1, clearedCm3: 0 });
  expect(plateCut(flat, cm3)!.mm).toBeCloseTo(300 + 2 * Math.PI * 5 + 60, -0.5);
  expect(plateCut(flat, cm3 - 4)!.clearedCm3).toBeCloseTo(4, 0);
  expect(plateCut({ ...flat, plate: false }, cm3)).toBeNull();
});

describe("G-code time", () => {
  it("adds moves at a feed, arcs, rapids and tools", () => {
    const g = gcodeTime(["%", "(PLATE 6MM)", "G21 G90 G17", "T1 M6", "G0 X0 Y0 Z5", "G1 Z-2 F500", "X100 F1000", "G3 X100 Y20 I0 J10", "G1 X0", "Y0", "G0 Z5", "T2 M06", "G81 X10 Y10 Z-7 R1 F200", "X20", "G80", "M30", "%"].join("\n"))!;
    // 7 mm at 500; 100 + half circle R10 + 100 + 20 at 1000; two holes of 8 mm at 200.
    expect(g.cutMinutes).toBeCloseTo(7 / 500 + (220 + Math.PI * 10) / 1000 + 16 / 200, 2);
    expect(g).toMatchObject({ toolChanges: 2, tools: ["T1", "T2"], deepestMm: -7, unread: [] });
    expect(g.feeds[0].feed).toBe(1000);
  });
  it("reads inches, relative moves and full circles", () => {
    const g = gcodeTime(["G20 G91", "G0 X1", "G1 X1 F10", "Y1", "X-1", "Y-1", "G2 I0.5 J0"].join("\n"))!;
    expect(g.cutMinutes).toBeCloseTo((4 + Math.PI) / 10, 2);
  });
  it("says nothing about a file that isn't a program", () => {
    expect(gcodeTime("PK\u0003\u0004 not gcode")).toBeNull();
    expect(gcodeTime("")).toBeNull();
  });
});
