// A label as the print head burns it: one bit a dot, 1 = black, most significant bit first, each
// row padded to whole bytes.
export type Bitmap = { w: number; h: number; stride: number; data: Uint8Array };

export function emptyBitmap(w: number, h: number): Bitmap {
  const stride = Math.ceil(w / 8);
  return { w, h, stride, data: new Uint8Array(stride * h) };
}
export const dot = (b: Bitmap, x: number, y: number) => x >= 0 && y >= 0 && x < b.w && y < b.h && (b.data[y * b.stride + (x >> 3)] & (0x80 >> (x & 7))) !== 0;
export function setDot(b: Bitmap, x: number, y: number) {
  b.data[y * b.stride + (x >> 3)] |= 0x80 >> (x & 7);
}

// A canvas's pixels as dots: darker than the middle is black. Thermal heads have no grey, and
// dithering would fray the QR's edges.
export function bitmapOf(rgba: Uint8ClampedArray, w: number, h: number): Bitmap {
  const out = emptyBitmap(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const light = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      if (rgba[i + 3] > 127 && light < 128) setDot(out, x, y);
    }
  return out;
}

// A quarter turn clockwise: the P15's tape comes out along the sticker's long side.
export function turned(b: Bitmap): Bitmap {
  const out = emptyBitmap(b.h, b.w);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (dot(b, x, y)) setDot(out, b.h - 1 - y, x);
  return out;
}
