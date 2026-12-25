"use client";

import { useEffect, useRef } from "react";
import { DOTS_PER_MM as DOTS, PRINTERS, stickerDots, type LabelSize, type PrinterKind } from "@/lib/labelPrinters";
import { dot, type Bitmap } from "@/lib/stickers/bitmap";
import type { StickerContent } from "@/lib/stickers/layout";
import { loadDraw } from "./printers";

function paint(canvas: HTMLCanvasElement, b: Bitmap) {
  canvas.width = b.w;
  canvas.height = b.h;
  const g = canvas.getContext("2d")!;
  const img = g.createImageData(b.w, b.h);
  for (let y = 0; y < b.h; y++)
    for (let x = 0; x < b.w; x++) {
      const i = (y * b.w + x) * 4;
      img.data.fill(dot(b, x, y) ? 17 : 255, i, i + 3);
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
}

// The sticker dot for dot as it will print, on a label of its shape.
export function StickerPreview({ content, kind, size, qr = true, draw }: { content?: StickerContent; kind: PrinterKind; size: LabelSize; qr?: boolean; draw?: (w: number, h: number) => Bitmap }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { w, h } = stickerDots(kind, size);
  useEffect(() => {
    let live = true;
    void loadDraw().then(({ stickerBitmap }) => {
      if (live && canvas.current) paint(canvas.current, draw ? draw(w, h) : stickerBitmap(content!, w, h, qr));
    });
    return () => {
      live = false;
    };
  }, [content, draw, w, h, qr]);
  const [across, tall] = [size.w * DOTS, size.h * DOTS];
  return (
    <div
      role="img"
      aria-label={`The sticker as it prints on the ${PRINTERS[kind].name}`}
      className="relative mx-auto flex w-full items-center justify-center overflow-hidden rounded-lg bg-white shadow-[0_1px_4px_rgba(17,19,24,0.35)]"
      style={{ aspectRatio: `${across} / ${tall}`, maxWidth: Math.min(across, 400) }}
    >
      <canvas ref={canvas} style={{ width: `${(w / across) * 100}%`, height: `${(h / tall) * 100}%` }} />
    </div>
  );
}
