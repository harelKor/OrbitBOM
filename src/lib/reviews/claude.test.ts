import { expect, it } from "vitest";
import { aiAuthor, textLines } from "./claude";

it("shows every Claude as Claude, another AI by its name", () => {
  expect(aiAuthor("Claude Opus 5.5")).toEqual({ name: "Claude", avatar: "/claude.svg" });
  expect(aiAuthor("Gemini 3")).toEqual({ name: "Gemini 3", avatar: null });
});

it("reads bold, headings, bullets and links, and leaves the rest as typed", () => {
  expect(textLines("## Shooter\n- **Hood** is 2 * 3 mm low\n\nFrom https://x.slack.com/archives/C1/p2, today")).toEqual([
    [{ text: "Shooter", bold: true }],
    [{ text: "• ", bold: false }, { text: "Hood", bold: true }, { text: " is 2 * 3 mm low", bold: false }],
    [],
    [{ text: "From ", bold: false }, { text: "https://x.slack.com/archives/C1/p2", bold: false, href: "https://x.slack.com/archives/C1/p2" }, { text: ", today", bold: false }],
  ]);
  expect(textLines("a ** b ** c")).toEqual([[{ text: "a ** b ** c", bold: false }]]);
  expect(textLines("javascript:alert(1)")[0][0].href).toBeUndefined();
});
