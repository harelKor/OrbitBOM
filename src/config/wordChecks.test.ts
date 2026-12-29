import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createTranslator } from "@/lib/hebrew/translate";
import { HEBREW } from "./hebrew";

describe("the Hebrew list", () => {
  it("writes n/m counts with number placeholders, so they never flip to m/n", () => {
    const flipped = Object.keys(HEBREW.patterns).filter((p) => /\{[^nm]\}\/|\/\{[^nm]\}/.test(p));
    expect(flipped).toEqual([]);
    expect(createTranslator(HEBREW)("1/16 parts done")).toBe("1/16 חלקים הושלמו");
  });
});

describe("error text", () => {
  it("is light in the dark theme", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx") && !/[\\/]scan[\\/]/.test(f));
    const dark = files.flatMap((f) =>
      readFileSync(join("src", f), "utf8")
        .split("\n")
        .filter((line) => /text-rose-700/.test(line) && !/dark:(hover:)?text-rose/.test(line))
        .map((line) => `${f}: ${line.trim()}`),
    );
    expect(dark).toEqual([]);
  });
});
