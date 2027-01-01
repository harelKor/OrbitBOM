// What is kept of every scan (Harel, 2026-12-31): how it was found, what Scan read off the part, what it offered and
// what was picked. Shared by the browser that sends it, its route and the page that shows how often Scan is right.
import { z } from "zod";

export const SCAN_WAYS = ["mat", "teeth", "ai", "web"] as const; // measured on the mat, teeth counted, the AI's look, Capture
export type ScanWay = (typeof SCAN_WAYS)[number];

const id = z.uuid();
export const offerSchema = z.object({ item: id.optional(), part: id.optional(), score: z.number().optional() }); // score: a part's likeness, or how far an item's size is off
export type ScanOffer = z.infer<typeof offerSchema>;
export const readSchema = z.object({
  mat: z.enum(["A4", "A3"]).optional(),
  size: z.array(z.number()).max(3).optional(), // mm across, both ways
  hole: z.number().optional(),
  loop: z.number().optional(), // a belt's length
  screw: z.object({ long: z.number(), head: z.number(), headLong: z.number(), shank: z.number() }).nullish(),
  teeth: z.number().int().optional(),
  text: z.string().max(200).optional(),
  ms: z.number().optional(), // from the part lying still to the answer
});
export type ScanRead = z.infer<typeof readSchema>;
export const pickedSchema = z.object({ item: id.optional(), part: id.optional(), none: z.literal(true).optional() });
export type ScanPicked = z.infer<typeof pickedSchema>;

export const MOST_OFFERS = 16;
export const newScanSchema = z.object({
  way: z.enum(SCAN_WAYS),
  read: readSchema,
  offered: z.array(offerSchema).max(MOST_OFFERS),
  photo: z.string().max(400_000).nullable(), // JPEG, base64
});
export type NewScan = z.infer<typeof newScanSchema>;

// Where in the list the picked one was, from 1; 0: it wasn't offered.
export function placeOf(offered: ScanOffer[], picked: ScanPicked): number {
  const mine = offered.filter((o) => (picked.item ? !!o.item : !!o.part));
  return mine.findIndex((o) => (picked.item ? o.item === picked.item : o.part === picked.part)) + 1;
}

export type ScanSum = { way: ScanWay; scans: number; picked: number; first: number; three: number; none: number };
export function sumUp(rows: { way: ScanWay; offered: ScanOffer[]; picked: ScanPicked | null }[]): ScanSum[] {
  return SCAN_WAYS.map((way) => {
    const mine = rows.filter((r) => r.way === way);
    const places = mine.flatMap((r) => (r.picked && !r.picked.none ? [placeOf(r.offered, r.picked)] : []));
    return { way, scans: mine.length, picked: places.length, first: places.filter((p) => p === 1).length, three: places.filter((p) => p > 0 && p <= 3).length, none: mine.filter((r) => r.picked?.none).length };
  }).filter((s) => s.scans);
}
