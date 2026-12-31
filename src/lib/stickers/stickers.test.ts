import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from "@zxing/library";
import { describe, expect, it } from "vitest";
import type { StickerMade } from "@/db/schema";
import { Credits, p15Job } from "@/lib/labelPrinters/p15";
import { b1Image } from "@/lib/labelPrinters/b1";
import { PRINTERS, PRINTER_KINDS, stickerDots } from "@/lib/labelPrinters";
import { pdfOfJpegs } from "@/lib/pdf";
import { bitmapOf, dot, emptyBitmap, setDot, turned, type Bitmap } from "./bitmap";
import { codeIn, isStickerCode, newCode, stickerUrl } from "./code";
import { layoutSticker, splitName, type Measure, type StickerContent } from "./layout";
import { qrOf } from "./qr";
import { failedQa, verdict, type PartNow } from "./state";

const measure: Measure = (text, size, bold) => text.length * size * (bold ? 0.6 : 0.52); // about Arial's
const PART: StickerContent = { kind: "part", code: "K7M2QX9D", name: "1690-27-311-01A Left plate", version: "V70", quantity: 4, place: "300 Intake, Robot A" };
const ITEM: StickerContent = { kind: "item", code: "K7M2QX9D", name: "WCP Spur Gear 36T", spec: "36T · 20 DP · 1/2 Hex", category: "Gears" };

describe("codes", () => {
  it("are 8 letters nobody misreads", () => {
    const codes = Array.from({ length: 500 }, newCode);
    expect(codes.every(isStickerCode)).toBe(true);
    expect(new Set(codes).size).toBe(500);
    expect(codes.join("")).not.toMatch(/[01OILUV]/);
  });
  it("come out of a scan, on any address, and nothing else does", () => {
    expect(codeIn(stickerUrl("K7M2QX9D"))).toBe("K7M2QX9D");
    expect(codeIn("https://parts.example.org/s/k7m2qx9d/")).toBe("K7M2QX9D");
    for (const other of ["K7M2QX9D", "217-3205", "https://wcproducts.com/products/spur-gears", "https://a.org/s/K7M2QX9", "https://a.org/x/s/K7M2QX9D", "https://a.org/s/K7M2QX9D?x=1"]) expect(codeIn(other)).toBeNull();
  });
});

describe("layout", () => {
  for (const kind of ["b1", "p15"] as const)
    for (const size of PRINTERS[kind].sizes)
      it(`${kind} ${size.id} without a QR code: all of it on the label, never smaller`, () => {
        const { w, h } = stickerDots(kind, size);
        for (const c of [PART, ITEM]) {
          const plain = layoutSticker(c, w, h, 0, measure);
          expect(plain.qr).toBeNull();
          for (const t of plain.texts) {
            const wide = measure(t.text, t.size, t.bold);
            const x = t.right ? t.x - wide : t.x;
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x + wide).toBeLessThanOrEqual(w + 0.01);
            expect(t.y).toBeGreaterThanOrEqual(0);
            expect(t.y + t.size).toBeLessThanOrEqual(h);
          }
          expect(plain.texts[0].size).toBeGreaterThanOrEqual(layoutSticker(c, w, h, 29, measure).texts[0].size);
          if (c.kind === "part") expect(plain.texts.map((t) => t.text).join("")).toMatch(/V70.*×4/);
        }
      });
  it("splits a part's number from its words", () => {
    expect(splitName("1690-27-311-01A Left plate")).toEqual({ title: "1690-27-311-01A", words: "Left plate" });
    expect(splitName("Bumper bracket")).toEqual({ title: "Bumper bracket", words: "" });
  });
  const LONG: StickerContent = { ...PART, name: `1690-27-311-01A ${"Very long roller mounting plate ".repeat(4)}`, version: "V170", quantity: 128, place: "300 Intake roller assembly upper, Robot A practice" };
  for (const kind of PRINTER_KINDS)
    for (const size of PRINTERS[kind].sizes)
      for (const [name, c] of [["part", PART], ["long", LONG], ["item", ITEM]] as const)
        it(`${kind} ${size.id} ${name}: everything on the label, off the QR`, () => {
          const { w, h } = stickerDots(kind, size);
          const { qr, texts, ...rest } = layoutSticker(c, w, h, 29, measure);
          if (!qr) throw new Error("no QR");
          const l = { ...rest, qr, texts };
          const side = 29 * l.qr.scale;
          expect(l.qr.scale).toBeGreaterThanOrEqual(3);
          expect(l.qr.x).toBeGreaterThanOrEqual(4 * l.qr.scale);
          expect(l.qr.y).toBeGreaterThanOrEqual(0);
          expect(l.qr.y + side).toBeLessThanOrEqual(h);
          for (const t of l.texts) {
            const wide = measure(t.text, t.size, t.bold);
            const x = t.right ? t.x - wide : t.x;
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x + wide).toBeLessThanOrEqual(w + 0.01);
            expect(t.y).toBeGreaterThanOrEqual(0);
            expect(t.y + t.size).toBeLessThanOrEqual(h);
            const beside = x >= l.qr.x + side + 3 * l.qr.scale;
            const above = t.y + t.size <= l.qr.y - 2 * l.qr.scale;
            expect(beside || above, `${t.text} touches the QR`).toBe(true);
          }
          // The number, the version and the amount are always there.
          const said = l.texts.map((t) => t.text).join("");
          if (c.kind === "part") {
            expect(said).toContain("1690-27-");
            expect(said).toContain("01A");
            expect(said).toContain(c.version);
            expect(said).toContain(`×${c.quantity}`);
          }
        });
});

// The dots as a camera's picture, a few pixels a dot, on white.
function read(b: Bitmap, px = 4): string {
  const pad = 12;
  const [w, h] = [(b.w + 2 * pad) * px, (b.h + 2 * pad) * px];
  const grey = new Uint8ClampedArray(w * h).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (dot(b, Math.floor(x / px) - pad, Math.floor(y / px) - pad)) grey[y * w + x] = 0;
  return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(grey, w, h)))).getText();
}
const qrDots = (scale: number) => {
  const qr = qrOf(stickerUrl("K7M2QX9D"));
  const b = emptyBitmap(qr.size * scale, qr.size * scale);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (qr.dark(Math.floor(x / scale), Math.floor(y / scale))) setDot(b, x, y);
  return { size: qr.size, b };
};

describe("the printed dots", () => {
  it("hold a QR of 29 squares that reads back, also turned for the P15", () => {
    const { size, b } = qrDots(3);
    expect(size).toBe(29);
    expect(read(b)).toBe(stickerUrl("K7M2QX9D"));
    expect(read(turned(b))).toBe(stickerUrl("K7M2QX9D"));
  });
  it("turn clockwise: the top left corner goes to the top right", () => {
    const b = emptyBitmap(10, 4);
    setDot(b, 0, 0);
    const t = turned(b);
    expect([t.w, t.h]).toEqual([4, 10]);
    expect(dot(t, 3, 0)).toBe(true);
    expect(t.data.reduce((n, x) => n + x, 0)).toBe(0x10);
  });
  it("take dark pixels only", () => {
    const b = bitmapOf(new Uint8ClampedArray([0, 0, 0, 255, 200, 200, 200, 255, 100, 100, 100, 255, 0, 0, 0, 0]), 4, 1);
    expect(b.data[0]).toBe(0b10100000);
  });
});

describe("Marklife P15", () => {
  const sticker = emptyBitmap(224, 96);
  setDot(sticker, 0, 95); // bottom left: the first dot of the first row out
  const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join(" ");
  it("sends wake up, start, 12 bytes a row, on to the next label, end", () => {
    const job = p15Job(sticker, { gap: true });
    expect(hex(job.slice(0, 27))).toBe(`${"00 ".repeat(15)}10 ff f1 02 1d 76 30 00 0c 00 e0 00`);
    expect(job[27]).toBe(0x80);
    expect(hex(job.slice(-6))).toBe("1d 0c 10 ff f1 45");
    expect(job.length).toBe(27 + 12 * 224 + 6);
  });
  it("feeds on an endless tape, and sets the darkness only when asked", () => {
    const job = p15Job(sticker, { gap: false, density: 3 });
    expect(hex(job.slice(0, 5))).toBe("1f 70 02 03 00");
    expect(hex(job.slice(-7))).toBe("1b 4a 64 10 ff f1 45");
  });
  it("sends only what the printer has room for", async () => {
    const c = new Credits(true);
    c.heard(new Uint8Array([2, 23, 0])); // a 23-byte link carries 20
    expect(c.packet).toBe(20);
    c.heard(new Uint8Array([2, 179, 0])); // more than the printer prints: stays at 95
    expect(c.packet).toBe(95);
    c.heard(new Uint8Array([1, 4]));
    for (let i = 0; i < 4; i++) await c.take(10_000);
    expect(c.left).toBe(0);
    let went = false;
    const next = c.take(10_000).then(() => (went = true));
    await Promise.resolve();
    expect(went).toBe(false);
    c.heard(new Uint8Array([1, 1]));
    await next;
    expect(went).toBe(true);
    await c.take(5); // a lost grant doesn't stop the print for good
  });
});

it("the B1 gets the same dots, rows from the top", () => {
  const b = emptyBitmap(384, 240);
  setDot(b, 0, 0);
  setDot(b, 383, 239);
  const img = b1Image(b);
  expect([img.cols, img.rows]).toEqual([384, 240]);
  expect(img.rowsData[0].rowDataBlack?.[0]).toBe(0x80);
  expect(img.rowsData.at(-1)?.rowDataBlack?.at(-1)).toBe(0x01);
});

describe("is it still right?", () => {
  const made: StickerMade = { name: "Plate", quantity: 4, material: "6061", shapeSig: "1,2,3", versionLabel: "V70", at: "2027-01-25T10:00:00.000Z" };
  const now: PartNow = { name: "Plate", quantity: 4, material: "6061", shapeSig: "1,2,3", versionLabel: "V70", gone: null, drawingChangedAt: null };
  const tone = (n: Partial<PartNow> | null, m: Partial<StickerMade> = {}) => verdict({ ...made, ...m }, n && { ...now, ...n }).tone;
  it("same shape is right, also in a newer version", () => {
    expect(tone({})).toBe("right");
    expect(tone({ versionLabel: "V72" })).toBe("right");
  });
  it("a changed shape is old, whatever else changed", () => {
    expect(tone({ shapeSig: "1,2,4" })).toBe("old");
    expect(verdict(made, { ...now, shapeSig: "1,2,4", quantity: 6, versionLabel: "V72" })).toEqual({ tone: "old", made: "V70", now: "V72", changes: [{ label: "Shape" }, { label: "Amount", from: "4", to: "6" }] });
  });
  it("only the amount, name, material or drawing: check", () => {
    expect(tone({ quantity: 6 })).toBe("check");
    expect(tone({ name: "Plate B" })).toBe("check");
    expect(tone({ material: null })).toBe("check");
    expect(tone({ drawingChangedAt: "2027-01-26T10:00:00.000Z" })).toBe("check");
    expect(tone({ drawingChangedAt: "2027-01-24T10:00:00.000Z" })).toBe("right");
  });
  it("not in the robot any more, or deleted: gone", () => {
    expect(tone({ gone: "removed" })).toBe("gone");
    expect(tone({ gone: "dismissed", shapeSig: "9" })).toBe("gone");
    expect(tone(null)).toBe("gone");
  });
  it("no fingerprint: can't tell, never green", () => {
    expect(tone({}, { shapeSig: null })).toBe("unknown");
    expect(tone({ shapeSig: null })).toBe("unknown");
  });
});

it("a PDF of several pages points at each of its objects", async () => {
  const jpeg = new Uint8Array([255, 216, 255, 217]);
  const text = Buffer.from(await pdfOfJpegs([{ jpeg, px: [10, 20] }, { jpeg, px: [10, 20] }], [595, 842]).arrayBuffer()).toString("latin1");
  expect(text).toContain("/Kids [3 0 R 6 0 R] /Count 2");
  const at = Number(text.match(/startxref\n(\d+)/)![1]);
  expect(text.slice(at, at + 4)).toBe("xref");
  const offsets = [...text.slice(at).matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
  expect(offsets).toHaveLength(8);
  offsets.forEach((o, i) => expect(text.slice(o).startsWith(`${i + 1} 0 obj`)).toBe(true));
});

describe("a scanned part that failed QA", () => {
  const made = { at: "2026-12-10T08:00:00.000Z" };
  const after = "2026-12-11T08:00:00.000Z";
  it("says so on the pieces that were checked, not on the ones made again", () => {
    expect(failedQa(made, null)).toBeNull();
    expect(failedQa(made, { at: after, pieces: null })).toBe("all");
    expect(failedQa(made, { at: after, pieces: { failed: 3, of: 10 } })).toBe("some");
    expect(failedQa({ at: "2026-12-12T08:00:00.000Z" }, { at: after, pieces: null })).toBeNull();
  });
});
