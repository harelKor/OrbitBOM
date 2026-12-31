import { describe, expect, it } from "vitest";
import { cleanTest, TEST_TEXT_MAX } from "./tests";

const photo = (k: string) => k.startsWith("prototypes/photos/");

describe("a prototype's test card", () => {
  it("keeps only the fields a save names, trimmed", () => {
    expect(cleanTest({ result: "  Jams at the top  ", verdict: "doesnt" }, photo)).toEqual({ set: { result: "Jams at the top", verdict: "doesnt" } });
    expect(cleanTest({ changed: "  ", verdict: null, photoKey: null }, photo)).toEqual({ set: { changed: null, verdict: null, photoKey: null } });
    expect(cleanTest({ question: "x".repeat(5000) }, photo)).toEqual({ set: { question: "x".repeat(TEST_TEXT_MAX) } });
  });
  it("needs a question, a known verdict and a test's own photo", () => {
    expect(cleanTest({ question: " " }, photo)).toEqual({ error: "Write what you want to find out." });
    expect(cleanTest({ verdict: "maybe" }, photo)).toHaveProperty("error");
    expect(cleanTest({ photoKey: "qa/photos/x.jpg" }, photo)).toHaveProperty("error");
    expect(cleanTest({ result: 5 }, photo)).toHaveProperty("error");
    expect(cleanTest(null, photo)).toHaveProperty("error");
  });
});
