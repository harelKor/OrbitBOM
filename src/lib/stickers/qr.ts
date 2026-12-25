import { QRCodeDecoderErrorCorrectionLevel, QRCodeEncoder } from "@zxing/library";

// A QR code's squares, row by row. Medium error correction: the short address fits 29 × 29, and
// about 15% of the code can be scratched. Loaded only when a sticker is drawn.
export type Qr = { size: number; dark: (x: number, y: number) => boolean };

export function qrOf(text: string): Qr {
  const m = QRCodeEncoder.encode(text, QRCodeDecoderErrorCorrectionLevel.M).getMatrix();
  return { size: m.getWidth(), dark: (x, y) => m.get(x, y) === 1 };
}
