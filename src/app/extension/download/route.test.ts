import { expect, it } from "vitest";
import { GET } from "./route";

it("the extension's zip has its files at the top, so the folder Windows makes of it loads in Chrome", async () => {
  const bytes = Buffer.from(await GET().arrayBuffer());
  const names: string[] = [];
  for (let i = bytes.indexOf("PK\x01\x02", 0, "latin1"); i >= 0; i = bytes.indexOf("PK\x01\x02", i + 4, "latin1")) names.push(bytes.toString("utf8", i + 46, i + 46 + bytes.readUInt16LE(i + 28)));
  expect(names).toEqual(["manifest.json", "onshape.js", "ui.js"]);
});
