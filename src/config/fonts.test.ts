import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Rubik's file holds Latin letters too: named first it took the whole English app (2026-12-29).
it("draws English in Jost, and only Hebrew falls through to Rubik", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const lists = [...css.matchAll(/--font-(?:sans|display):([^;]+);/g)].map((m) => m[1]);
  expect(lists).toHaveLength(2);
  for (const list of lists) expect(list.trim()).toMatch(/^var\(--font-jost\), var\(--font-hebrew\), /);
});
