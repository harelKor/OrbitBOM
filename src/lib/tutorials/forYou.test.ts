import { describe, expect, it } from "vitest";
import { FOR_YOU, isForYou, splitForYou } from "./forYou";
import { TUTORIALS, tutorialBySlug } from "./index";

describe("tutorials for you", () => {
  it("names real tutorials, each one meant for that team", () => {
    for (const mode of ["build", "cad", "edit"] as const) {
      expect(FOR_YOU[mode].length).toBeGreaterThan(3);
      for (const slug of FOR_YOU[mode]) {
        const t = tutorialBySlug(slug);
        expect(t, slug).not.toBeNull();
        expect(isForYou(t!, mode), `${slug} for ${mode}`).toBe(true);
      }
    }
  });

  it("puts a team's own first and loses none", () => {
    const { yours, others } = splitForYou(TUTORIALS, "build");
    expect(yours.length + others.length).toBe(TUTORIALS.length);
    expect(others.every((t) => !t.who.includes("build") && !t.who.includes("everyone"))).toBe(true);
    expect(others.length).toBeGreaterThan(0);
  });

  it("holds nothing back from admins, or from someone with no team yet", () => {
    for (const mode of ["edit", "none"] as const) expect(splitForYou(TUTORIALS, mode).others).toEqual([]);
  });
});
