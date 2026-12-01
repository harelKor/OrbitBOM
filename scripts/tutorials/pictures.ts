// Placeholder pictures for the demo seed's shop map zones (R2 is unset locally, so they are files
// under public/, served by `npm run dev` like the category pictures). Plain SVG: a wall with the
// cabinets, shelves and bins drawn exactly under the zone's spots, so the spot tags sit on them.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type PictureSpot = { x: number; y: number; w: number; h: number; kind: "drawer" | "shelf" | "bin" | "zone" };
// `desks`: computer desks (centre x, 0..1) drawn under the PC station icons (seed.ts STATION_PCS).
export type ZonePicture = { file: string; w: number; h: number; wall: string; spots: PictureSpot[]; panorama?: boolean; desks?: number[] };

export const PICTURE_DIR = "public/tutorials-demo";
export const pictureUrl = (file: string) => `/tutorials-demo/${file}`;

export function writePictures(pictures: ZonePicture[]) {
  mkdirSync(PICTURE_DIR, { recursive: true });
  for (const p of pictures) writeFileSync(join(PICTURE_DIR, p.file), svg(p));
}

function svg(p: ZonePicture): string {
  const { w, h } = p;
  const floorY = h * 0.86;
  const parts: string[] = [];
  parts.push(`<defs>
    <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.wall}" stop-opacity="0.75"/><stop offset="1" stop-color="${p.wall}"/></linearGradient>
    <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b7280"/><stop offset="1" stop-color="#374151"/></linearGradient>
    <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e5e7eb"/><stop offset="1" stop-color="#9ca3af"/></linearGradient>
    <linearGradient id="red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ef4444"/><stop offset="1" stop-color="#b91c1c"/></linearGradient>
  </defs>`);
  parts.push(`<rect width="${w}" height="${h}" fill="url(#wall)"/>`);
  // Wall panels and a window strip, so the picture reads as a room and not a diagram.
  for (let x = 0; x < w; x += 200) parts.push(`<rect x="${x}" y="0" width="2" height="${floorY}" fill="#000" opacity="0.06"/>`);
  parts.push(`<rect x="0" y="${h * 0.04}" width="${w}" height="${h * 0.05}" fill="#fff" opacity="0.18"/>`);
  parts.push(`<rect x="0" y="${floorY}" width="${w}" height="${h - floorY}" fill="url(#floor)"/>`);
  for (const x of p.desks ?? []) parts.push(desk(x, w, h));
  for (const s of p.spots) parts.push(furniture(s, w, h));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${parts.join("")}</svg>`;
}

function furniture(s: PictureSpot, W: number, H: number): string {
  const x = (s.x - s.w / 2) * W;
  const y = (s.y - s.h / 2) * H;
  const w = s.w * W;
  const h = s.h * H;
  const out: string[] = [];
  if (s.kind === "drawer") {
    // A red tool-chest drawer with its handle.
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="url(#red)" stroke="#7f1d1d" stroke-width="3"/>`);
    out.push(`<rect x="${x + w * 0.3}" y="${y + h * 0.42}" width="${w * 0.4}" height="${Math.max(6, h * 0.14)}" rx="4" fill="url(#metal)"/>`);
  } else if (s.kind === "shelf") {
    // A shelf board with boxes and stock on it.
    out.push(`<rect x="${x}" y="${y + h * 0.86}" width="${w}" height="${h * 0.14}" fill="#78350f"/>`);
    const n = Math.max(2, Math.round(w / 90));
    for (let i = 0; i < n; i++) {
      const bw = (w / n) * 0.8;
      const bh = h * (0.45 + ((i * 37) % 30) / 100);
      out.push(`<rect x="${x + (w / n) * i + (w / n) * 0.1}" y="${y + h * 0.86 - bh}" width="${bw}" height="${bh}" rx="4" fill="${["#93c5fd", "#d1d5db", "#fcd34d", "#a7f3d0"][i % 4]}" stroke="#1f2937" stroke-opacity="0.35" stroke-width="2"/>`);
    }
  } else if (s.kind === "bin") {
    // A blue parts bin with its label slot.
    out.push(`<path d="M${x} ${y} h${w} l${-w * 0.08} ${h} h${-w * 0.84} z" fill="#2563eb" stroke="#1e3a8a" stroke-width="3"/>`);
    out.push(`<rect x="${x + w * 0.3}" y="${y + h * 0.25}" width="${w * 0.4}" height="${h * 0.22}" fill="#fff" opacity="0.85"/>`);
  } else {
    // A door to another zone.
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#334155" stroke="#0f172a" stroke-width="4"/>`);
    out.push(`<circle cx="${x + w * 0.82}" cy="${y + h * 0.55}" r="${Math.max(5, w * 0.05)}" fill="url(#metal)"/>`);
  }
  return out.join("");
}

// A desk with a monitor on it, the monitor's middle at y 0.47 (where the PC icon sits).
function desk(cx: number, W: number, H: number): string {
  const w = 0.06 * W;
  const x = cx * W - w / 2;
  const top = 0.58 * H;
  const mw = w * 0.5;
  return [
    `<rect x="${x}" y="${top}" width="${w}" height="${H * 0.025}" rx="4" fill="#92400e"/>`,
    `<rect x="${x + w * 0.06}" y="${top}" width="${w * 0.05}" height="${H * 0.86 - top}" fill="#78350f"/>`,
    `<rect x="${x + w * 0.89}" y="${top}" width="${w * 0.05}" height="${H * 0.86 - top}" fill="#78350f"/>`,
    `<rect x="${cx * W - mw / 2}" y="${H * 0.41}" width="${mw}" height="${H * 0.12}" rx="5" fill="#111827" stroke="#4b5563" stroke-width="3"/>`,
    `<rect x="${cx * W - 6}" y="${H * 0.53}" width="12" height="${top - H * 0.53}" fill="#4b5563"/>`,
  ].join("");
}
