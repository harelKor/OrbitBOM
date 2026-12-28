// The part in a camera frame, laid level for the eye (lib/recognize/parts.ts): turned so its long side lies flat, cut
// square round it, as it is and alone on white, each both ways up. The drawn views of the meshes are cut the same way.
import type { View } from "@/components/inventory/scan/sight";
import { look } from "@/components/inventory/scan/eye";
import { EYE_SIZE } from "@/lib/recognize/eye";
import type { Look } from "@/lib/recognize/looks";
import { levelOf } from "@/lib/recognize/parts";

type Frame = HTMLVideoElement | HTMLCanvasElement | HTMLImageElement;
export type LevelCuts = { plain: [Uint8ClampedArray, Uint8ClampedArray]; white: [Uint8ClampedArray, Uint8ClampedArray] };

const widthOf = (f: Frame) => (f instanceof HTMLVideoElement ? f.videoWidth : f instanceof HTMLImageElement ? f.naturalWidth : f.width);

const square = () => {
  const c = document.createElement("canvas");
  c.width = c.height = EYE_SIZE;
  return c.getContext("2d", { willReadFrequently: true })!;
};

// The picture upside down: its pixels in the other order.
export function halfTurn(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0, j = rgba.length - 4; j >= 0; i += 4, j -= 4) for (let c = 0; c < 4; c++) out[i + c] = rgba[j + c];
  return out;
}

export function createLeveller() {
  const plain = square();
  const white = square();
  const shape = document.createElement("canvas");
  return {
    // Null: no part's outline to go by yet.
    cut(frame: Frame, view: Pick<View, "mask" | "w" | "h">): LevelCuts | null {
      const { mask, w, h } = view;
      const fw = widthOf(frame);
      const l = mask && fw ? levelOf(mask, w, h) : null;
      if (!mask || !l) return null;
      const k = fw / w; // the mask's pixels to the frame's
      const place = (g: CanvasRenderingContext2D, scale: number) => {
        g.setTransform(1, 0, 0, 1, EYE_SIZE / 2, EYE_SIZE / 2);
        g.scale(EYE_SIZE / l.side / scale, EYE_SIZE / l.side / scale);
        g.rotate(-l.angle);
        g.translate(-l.cx * scale, -l.cy * scale);
      };
      const fill = (g: CanvasRenderingContext2D, colour: string) => {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = colour;
        g.fillRect(0, 0, EYE_SIZE, EYE_SIZE);
      };
      plain.imageSmoothingQuality = "high";
      fill(plain, "#808080");
      place(plain, k);
      plain.drawImage(frame, 0, 0);

      if (shape.width !== w || shape.height !== h) Object.assign(shape, { width: w, height: h });
      const g = shape.getContext("2d")!;
      const px = g.createImageData(w, h);
      for (let i = 0; i < w * h; i++) px.data[i * 4 + 3] = Math.max(0, Math.min(1, (mask[i] - 0.3) / 0.4)) * 255;
      g.putImageData(px, 0, 0);
      white.globalCompositeOperation = "source-over";
      white.setTransform(1, 0, 0, 1, 0, 0);
      white.clearRect(0, 0, EYE_SIZE, EYE_SIZE);
      place(white, 1);
      white.drawImage(shape, 0, 0);
      white.setTransform(1, 0, 0, 1, 0, 0);
      white.globalCompositeOperation = "source-in";
      white.drawImage(plain.canvas, 0, 0);
      white.globalCompositeOperation = "destination-over";
      fill(white, "#fff");

      const a = plain.getImageData(0, 0, EYE_SIZE, EYE_SIZE).data;
      const b = white.getImageData(0, 0, EYE_SIZE, EYE_SIZE).data;
      return { plain: [a, halfTurn(a)], white: [b, halfTurn(b)] };
    },
  };
}

// The four looks of a cut, as a shelf's `compare` takes them (`quick`, on a device with no graphics chip for it: only the two on white). The cut is used up: its pictures move to the worker. Null: the eye isn't there.
export async function lookLevel(cuts: LevelCuts, quick = false): Promise<Look[][] | null> {
  const ways: Look[][] = [];
  for (const pair of quick ? [cuts.white] : [cuts.white, cuts.plain]) {
    const both: Look[] = [];
    for (const picture of pair) {
      const seen = await look(picture);
      if (!seen) return null;
      both.push(seen.vec);
    }
    ways.push(both);
  }
  return ways;
}
