import { bitmapOf, emptyBitmap, setDot, type Bitmap } from "./bitmap";
import { stickerUrl } from "./code";
import { layoutSticker, type Measure, type StickerContent } from "./layout";
import { qrOf } from "./qr";

// A sticker drawn in the browser: the layout's texts on a canvas, the QR square by square.

// Plain sans letters: they stay readable at 2 mm where the app's own font thins out.
const font = (size: number, bold: boolean) => `${bold ? 700 : 400} ${size}px Arial, Helvetica, "Noto Sans Hebrew", sans-serif`;

function context(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, w, h);
  return g;
}

// Onto `g` in dots from its current origin; `withQr` false leaves the code off.
function paintSticker(g: CanvasRenderingContext2D, c: StickerContent, w: number, h: number, withQr: boolean) {
  const measure: Measure = (text, size, bold) => {
    g.font = font(size, bold);
    return g.measureText(text).width;
  };
  const qr = withQr ? qrOf(stickerUrl(c.code)) : null;
  const l = layoutSticker(c, w, h, qr?.size ?? 0, measure);
  g.fillStyle = "#000";
  g.textBaseline = "top";
  g.direction = "ltr";
  for (const t of l.texts) {
    g.font = font(t.size, t.bold);
    g.textAlign = t.right ? "right" : "left";
    g.fillText(t.text, t.x, t.y);
  }
  if (!qr || !l.qr) return;
  for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) if (qr.dark(x, y)) g.fillRect(l.qr.x + x * l.qr.scale, l.qr.y + y * l.qr.scale, l.qr.scale, l.qr.scale);
}

export function stickerBitmap(c: StickerContent, w: number, h: number, withQr = true): Bitmap {
  const g = context(w, h);
  paintSticker(g, c, w, h, withQr);
  return bitmapOf(g.getImageData(0, 0, w, h).data, w, h);
}

// The test page's frame: a border on the very edge dots and a diagonal, to see what gets cut off.
export function borderBitmap(w: number, h: number): Bitmap {
  const b = emptyBitmap(w, h);
  for (let x = 0; x < w; x++) {
    for (const y of [0, 1, h - 2, h - 1]) setDot(b, x, y);
    setDot(b, x, Math.min(h - 1, Math.floor((x * h) / w)));
  }
  for (let y = 0; y < h; y++) for (const x of [0, 1, w - 2, w - 1]) setDot(b, x, y);
  return b;
}
