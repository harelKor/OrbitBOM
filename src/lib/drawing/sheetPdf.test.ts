import { inflateSync } from "node:zlib";
import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./svg", () => ({ drawingSvg: () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 297 210"><rect width="148" height="210" fill="#ff0000"/></svg>' }));

it("a factory pack's PDF holds the sheet at print size, white where nothing is drawn", async () => {
  const { sheetPdf } = await import("./sheetPng");
  const pdf = Buffer.from(await sheetPdf({ sheet: { w: 297, h: 210 } } as never));
  const text = pdf.toString("latin1");
  const [, w, h, length] = text.match(/\/Width (\d+) \/Height (\d+) .*\/FlateDecode \/Length (\d+)/)!.map(Number);
  expect(w).toBe(2480);
  expect(text).toContain("/MediaBox [0 0 841.89 595.28]");
  const at = text.indexOf("stream\n") + 7;
  const rgb = inflateSync(pdf.subarray(at, at + length));
  expect(rgb.length).toBe(w * h * 3);
  expect([...rgb.subarray(30, 33)]).toEqual([255, 0, 0]);
  expect([...rgb.subarray((w - 10) * 3, (w - 10) * 3 + 3)]).toEqual([255, 255, 255]);
});
