import { EYE_SIZE } from "@/lib/recognize/eye";
import { packLooks, shelfOf, VIEWS, type ItemLooks, type Look, type Shelf } from "@/lib/recognize/looks";
import type { Item } from "../types";
import { eyeState, look } from "./eye";

// Every item's looks (lib/recognize/looks.ts), for the camera to be compared with. They come from the
// server; a picture nobody's browser has read yet, or a new one, is read here, one between the
// camera's own looks, and shared with everyone. So it's done once for the whole team.

const SEND_AT = 10; // pictures read before they're shared
const failed = new Set<string>(); // pictures this device couldn't fetch, not tried again this visit

// A picture link is signed anew all the time; its path is the picture.
export const pictureKey = (url: string) => {
  try {
    return new URL(url, location.href).pathname.slice(-300);
  } catch {
    return url.slice(-300);
  }
};

async function pictureLooks(url: string): Promise<Look[] | null> {
  // The same link was shown by an <img> without CORS: the browser's copy of that can't be read.
  const res = await fetch(url, { mode: "cors", cache: "no-store" });
  if (!res.ok) return null;
  const bmp = await createImageBitmap(await res.blob());
  const c = document.createElement("canvas");
  c.width = c.height = EYE_SIZE;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  const out: Look[] = [];
  for (let k = 0; k < VIEWS; k++) {
    // straight, seen from the side and tilted, upside down
    const squeeze = [1, 0.75, 1][k];
    const turn = ([0, 35, 180][k] * Math.PI) / 180;
    const w = bmp.width * squeeze;
    const h = bmp.height;
    const wide = Math.abs(w * Math.cos(turn)) + Math.abs(h * Math.sin(turn));
    const high = Math.abs(w * Math.sin(turn)) + Math.abs(h * Math.cos(turn));
    const s = EYE_SIZE / Math.max(wide, high);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#fff";
    g.fillRect(0, 0, EYE_SIZE, EYE_SIZE);
    g.translate(EYE_SIZE / 2, EYE_SIZE / 2);
    g.rotate(turn);
    g.drawImage(bmp, (-w * s) / 2, (-h * s) / 2, w * s, h * s);
    const seen = await look(g.getImageData(0, 0, EYE_SIZE, EYE_SIZE).data);
    if (!seen) return null;
    out.push(seen.vec);
  }
  bmp.close();
  return out;
}

const post = (body: object) => fetch("/api/inventory/looks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);

let turn = 0;

// `give` gets the shelf as soon as it's here, and again as pictures are read. `share`: this member's
// browser may save what it reads. `quiet`: a slow device reads pictures only while the camera isn't running. It goes on after Scan closes, until the eye rests or Scan opens again.
export async function openShelf(o: { items: Item[]; share: boolean; give: (s: Shelf) => void; quiet: () => boolean }) {
  const mine = ++turn;
  const stopped = () => turn !== mine;
  const res = await fetch("/api/inventory/looks", { cache: "no-store" }).catch(() => null);
  const kept = res?.ok ? (((await res.json().catch(() => null)) as { items?: ItemLooks[] } | null)?.items ?? []) : [];
  const here = new Set(o.items.map((i) => i.id));
  const rows = new Map(kept.filter((r) => here.has(r.itemId)).map((r) => [r.itemId, r]));
  if (stopped()) return;
  o.give(shelfOf([...rows.values()]));

  const todo = o.items.filter((i) => i.thumbUrl && rows.get(i.id)?.picture !== pictureKey(i.thumbUrl) && !failed.has(pictureKey(i.thumbUrl)));
  let batch: { itemId: string; picture: string; looks: string }[] = [];
  const flush = async () => {
    if (!batch.length) return;
    o.give(shelfOf([...rows.values()]));
    const pictures = batch;
    batch = [];
    if (o.share) await post({ pictures });
  };
  for (const item of todo) {
    for (;;) {
      if (stopped()) return flush();
      const eye = eyeState();
      if (eye.kind === "failed" || eye.kind === "off") return flush();
      if (eye.kind === "ready" && (eye.chip === "gpu" || o.quiet())) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    const picture = pictureKey(item.thumbUrl!);
    const looks = await pictureLooks(item.thumbUrl!).catch(() => null);
    if (!looks) {
      failed.add(picture);
      continue;
    }
    const row = { itemId: item.id, picture, looks: packLooks(looks) };
    rows.set(item.id, { ...row, learned: rows.get(item.id)?.learned ?? [] });
    batch.push(row);
    if (batch.length >= SEND_AT) await flush();
  }
  await flush();
}

// Someone took what the camera saw as this item: next time it's known by that too.
export const learn = (itemId: string, looks: Look[]) => void post({ learn: { itemId, looks: packLooks(looks) } });
