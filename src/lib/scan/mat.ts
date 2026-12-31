// The mat Scan measures on (plan/scan-2.md, Harel 2026-12-31): a printed sheet of one strong colour with a ring of
// square markers. The markers' places are known to a tenth of a millimetre, so one photo gives the camera's place,
// and with it real sizes at any angle. Two sheets, each with markers of its own, so a photo says which one it is.
// Printed from public/scan/mat-A4.pdf and mat-A3.pdf (scripts/scan-mat.ts draws them from what's here).

export type Mat = {
  id: "A4" | "A3";
  w: number; // mm
  h: number;
  tag: number; // a marker's white square, mm
  first: number; // its first marker's number
  at: [number, number][]; // each marker's top left corner, mm
  line: { x: number; y: number; w: number; h: number }; // the white strip with the 100 mm line
};

const ring = (xs: number[], ys: number[]) => ys.flatMap((y, j) => xs.flatMap((x, i): [number, number][] => (i % (xs.length - 1) && j % (ys.length - 1) ? [] : [[x, y]])));

export const MATS: Mat[] = [
  { id: "A4", w: 297, h: 210, tag: 20, first: 20, at: ring([8, 95, 182, 269], [8, 95, 182]), line: { x: 95, y: 166, w: 106, h: 9 } },
  { id: "A3", w: 420, h: 297, tag: 26, first: 0, at: ring([8, 102.5, 197, 291.5, 386], [8, 135.5, 263]), line: { x: 45, y: 246, w: 106, h: 9 } },
];
export const BLACK = 0.8; // of the white square: the marker itself
export const CELLS = 8; // a marker's black frame, and 6 × 6 squares inside

// Hot pink: strong on any printer, still pink in a shadow, and hardly any part is (blue parts vanished on the first,
// Orbit blue mat). Scan reads the colour off the sheet, so an older blue mat works too.
export const MAT_COLOUR = "#f0148c";

// AprilTag 36h11, markers 0-29: their 6 × 6 squares row by row, 1 = white. Any two differ in 11 squares at least.
// prettier-ignore
export const CODES = ["001000011010000101000110101110101011","100100101101000110001111111010011011","011100001000100100000001010010111011","000110010011100101111001111000100111","010001000001010100111101001111010111","001101011100110101011011100011001111","101000010000101110100101011010100000","001010111000011101001010011000001000","101101010111111110111000110101000100","010011100010000010110101101001100100","011000011101100010010111111100101100","101010110011010001101001111111111100","010110010100110010100100010111000010","111110100001110000101101001011100010","100101111100001001001011100101110010","011101011001001010000110001001001010","000111001010101011111110100110011010","001100100011011011011101110000010110","100010000100111001010010011111010110","010101110111000110101000110001111110","111101010010100100100101101110000001","001011100101100111001100000110100001","011111111010010110001010101100110001","111010110100001100111000010011111001","001110010001001111010101001101000101","110101111001101100011010001110110101","000011011111101111100111011010001101","010111001101011110100000001100011101","101110011100100011110111101001001011","010001101001100001111110000001101011"];

// Which sheet a marker is on, and the four corners of its black square, clockwise from the top left as printed.
export function markerPlace(id: number): { mat: Mat; corners: [number, number][] } | null {
  const mat = MATS.find((m) => id >= m.first && id < m.first + m.at.length);
  if (!mat) return null;
  const [x, y] = mat.at[id - mat.first];
  const a = (mat.tag * (1 - BLACK)) / 2;
  const s = mat.tag * BLACK;
  return { mat, corners: [[x + a, y + a], [x + a + s, y + a], [x + a + s, y + a + s], [x + a, y + a + s]] };
}
