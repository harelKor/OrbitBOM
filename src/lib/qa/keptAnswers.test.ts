import { afterEach, beforeEach, expect, it, vi } from "vitest";

const store = (broken = false) => {
  const m = new Map<string, string>();
  const no = () => {
    throw new Error("no storage");
  };
  return broken
    ? { getItem: no, setItem: no, removeItem: no, key: no, length: 1 }
    : { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } };
};
// A fresh module = the page opened again: only the device's storage is left.
const open = async () => {
  vi.resetModules();
  return import("./keptAnswers");
};
const HOUR = 3600_000;
const lines = [{ key: "t:1", text: "Flat" }, { key: "d:thickness", text: "Thickness", nominal: "3 ±0.1" }, { key: "p:2", text: "Clean" }];
const answers = { "t:1": { pass: true, seen: "Flat" }, "d:thickness": { pass: false, seen: "Thickness\n3 ±0.1" } };

beforeEach(() => vi.stubGlobal("localStorage", store()));
afterEach(() => vi.unstubAllGlobals());

it("goes on where the same QA was left, on this device", async () => {
  (await open()).keepAnswers("a", "r1", answers, 1000);
  const { keptAnswers } = await open();
  expect(keptAnswers("a", "r1", lines, 2000)).toEqual({ answers, at: new Date(1000).toISOString() });
  expect(keptAnswers("b", "r1", lines, 2000)).toBeNull();
});

it("never answers another QA of the part", async () => {
  (await open()).keepAnswers("a", "r1", answers, 1000);
  const { keptAnswers } = await open();
  expect(keptAnswers("a", "r2", lines, 2000)).toBeNull();
  // And the old one is gone for good, not waiting for its round to come back.
  expect(keptAnswers("a", "r1", lines, 2000)).toBeNull();
});

it("forgets a line that's gone, an answer taken back, and everything after a day", async () => {
  const { keptAnswers, keepAnswers } = await open();
  keepAnswers("a", "r1", answers, 0);
  expect(keptAnswers("a", "r1", [lines[0]], HOUR)?.answers).toEqual({ "t:1": { pass: true, seen: "Flat" } });
  expect(keptAnswers("a", "r1", [lines[2]], HOUR)).toBeNull();
  expect(keptAnswers("a", "r1", lines, 25 * HOUR)).toBeNull();
  keepAnswers("a", "r1", answers, 0);
  keepAnswers("a", "r1", {}, 1);
  expect(keptAnswers("a", "r1", lines, 2)).toBeNull();
  keepAnswers("old", "r1", answers, 0);
  (await open()).keptAnswers("other", "x", lines, 25 * HOUR);
  expect(localStorage.length).toBe(0);
});

it("is cleared once the QA is sent", async () => {
  const { keptAnswers, keepAnswers, forgetAnswers } = await open();
  keepAnswers("a", "r1", answers);
  forgetAnswers("a");
  expect(keptAnswers("a", "r1", lines)).toBeNull();
});

it("works with no storage, for the visit", async () => {
  vi.stubGlobal("localStorage", store(true));
  const { keptAnswers, keepAnswers, forgetAnswers } = await open();
  keepAnswers("a", "r1", answers);
  expect(keptAnswers("a", "r1", lines)?.answers).toEqual(answers);
  forgetAnswers("a");
  expect(keptAnswers("a", "r1", lines)).toBeNull();
});

it("ignores what isn't answers", async () => {
  localStorage.setItem("orbit:qa:a", "{broken");
  expect((await open()).keptAnswers("a", "r1", lines)).toBeNull();
});

it("asks again a line whose size or tolerance changed since it was answered", async () => {
  const { keptAnswers, keepAnswers } = await open();
  keepAnswers("a", "r1", answers, 0);
  const now = [lines[0], { ...lines[1], nominal: "3 ±0.05" }, lines[2]];
  expect(keptAnswers("a", "r1", now, HOUR)?.answers).toEqual({ "t:1": answers["t:1"] });
  // An answer kept without what it was given for holds for nothing.
  localStorage.setItem("orbit:qa:b", JSON.stringify({ round: "r1", at: 0, answers: { "t:1": { pass: true } } }));
  expect((await open()).keptAnswers("b", "r1", lines, HOUR)).toBeNull();
});
