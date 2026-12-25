import { expect, it } from "vitest";
import { packFiles } from "./packFiles";

const [a, b, pdf] = [1, 2, 3].map((n) => new Uint8Array([n]));

it("puts each Beth El part in its own folder with its drawing, two of a name apart", () => {
  const files = packFiles([{ name: "Plate_qty2.x_t", bytes: a, pdf }, { name: "Plate_qty2.x_t", bytes: b, pdf: null }], true);
  expect(files).toEqual([
    ["Plate_qty2/Plate_qty2.x_t", a],
    ["Plate_qty2/Plate_qty2.pdf", pdf],
    ["Plate_qty2 (2)/Plate_qty2 (2).x_t", b],
  ]);
});
it("leaves other factories' packs flat, without drawings", () => {
  expect(packFiles([{ name: "Plate.x_t", bytes: a }, { name: "Plate.x_t", bytes: b }], false)).toEqual([["Plate.x_t", a], ["Plate (2).x_t", b]]);
});
