// Reads barcodes and QR codes for browsers with no reader of their own (iPhones, laptops), off the page's
// thread: a full frame takes long enough to make the picture stutter. Built by `npm run worker`.
import { BinaryBitmap, HybridBinarizer, MultiFormatReader, RGBLuminanceSource } from "@zxing/library";

console.warn = () => {}; // the library warns about every frame with no code in it
const reader = new MultiFormatReader();
addEventListener("message", (e: MessageEvent<{ rgba: Uint8ClampedArray; w: number; h: number }>) => {
  const { rgba, w, h } = e.data;
  const grey = new Uint8ClampedArray(w * h);
  for (let i = 0; i < grey.length; i++) grey[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
  let code: string | null = null;
  try {
    code = reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(grey, w, h)))).getText();
  } catch {
    // no code in this frame
  }
  postMessage(code);
});
