import { formatCode, formatPrototypeCode, parseCode, parsePrototypeCode, prototypeTextOf, textOf } from "@/lib/naming/code";

// Where everything sits on a sticker (plan/part-stickers.md §2), in printer dots (8 a millimetre).
// No canvas in here: `measure` says how wide a text is, so the same maths runs in a test.

export type StickerContent =
  // `version`: the BOM version it was made to; `quantity`: the amount it was released with.
  | { kind: "part"; code: string; name: string; version: string | null; quantity: number; place: string }
  // The amount and the place aren't on it: they change, and the scan shows both.
  | { kind: "item"; code: string; name: string; spec: string; category: string }
  // A drawer, shelf, bin or zone (Harel, 2026-12-27): its name and the zone it's in.
  | { kind: "place"; code: string; name: string; zone: string };

export type TextOp = { text: string; x: number; y: number; size: number; bold: boolean; right?: boolean }; // y: the line's top; `right`: x is its right end
export type StickerLayout = { w: number; h: number; qr: { x: number; y: number; scale: number } | null; texts: TextOp[] };
export type Measure = (text: string, size: number, bold: boolean) => number;

const PAD = 8; // 1 mm
const QUIET = 4; // white squares a QR needs around it
const GAP = 4; // between two texts
const LINE = 1.12; // a line's height over its letters'
const lineH = (size: number) => Math.ceil(size * LINE);

// A part's name as its number and its words: "1690-27-311-01A Left plate". No number: all title.
export function splitName(name: string): { title: string; words: string } {
  const c = parseCode(name);
  if (c) return { title: formatCode(c), words: textOf(name) };
  const p = parsePrototypeCode(name);
  if (p) return { title: formatPrototypeCode(p.year, p.token, p.n), words: prototypeTextOf(name) };
  return { title: name, words: "" };
}

// Lines no wider than `maxW`, broken after a space or a dash; null when a single piece is too wide.
function wrap(text: string, size: number, bold: boolean, maxW: number, measure: Measure): string[] | null {
  const lines: string[] = [];
  let line = "";
  for (const piece of text.match(/[^\s-]*(?:-|\s+|$)/g)?.filter(Boolean) ?? []) {
    if (measure(piece.trimEnd(), size, bold) > maxW) return null;
    if (line && measure((line + piece).trimEnd(), size, bold) > maxW) {
      lines.push(line.trimEnd());
      line = piece;
    } else line += piece;
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

// The biggest letters that fit the box in at most `lines` lines; at the smallest, cut with "…".
export function fitText(text: string, box: { w: number; h: number; max: number; min: number; lines: number; bold: boolean }, measure: Measure): { size: number; lines: string[] } | null {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean || lineH(box.min) > box.h) return null;
  for (let size = box.max; size >= box.min; size--) {
    const lines = wrap(clean, size, box.bold, box.w, measure);
    if (lines && lines.length <= box.lines && lines.length * lineH(size) <= box.h) return { size, lines };
  }
  const size = box.min;
  const room = Math.max(1, Math.min(box.lines, Math.floor(box.h / lineH(size))));
  const lines: string[] = [];
  let rest = clean;
  while (rest && lines.length < room) {
    let n = rest.length;
    const last = lines.length === room - 1;
    while (n > 1 && measure(rest.slice(0, n) + (last && n < rest.length ? "…" : ""), size, box.bold) > box.w) n--;
    lines.push(rest.slice(0, n).trimEnd() + (last && n < rest.length ? "…" : ""));
    rest = rest.slice(n).trimStart();
  }
  return { size, lines };
}

type Block = { text: string; max: number; min: number; lines: number; bold: boolean } | { left: string; right: string; max: number; min: number };
const minHeight = (b: Block) => lineH(b.min);

// Blocks one under the other in a column. An earlier one never takes the room the next `keep` need;
// what doesn't fit after that is left out.
function column(blocks: Block[], box: { x: number; y: number; w: number; h: number }, keep: number, measure: Measure): TextOp[] {
  const texts: TextOp[] = [];
  let y = box.y;
  blocks.forEach((b, i) => {
    const later = blocks.slice(i + 1, keep).reduce((sum, k) => sum + minHeight(k) + GAP, 0);
    const h = box.y + box.h - y - later;
    if ("left" in b) {
      let size = Math.min(b.max, Math.floor(h / LINE));
      while (size > b.min && measure(b.left, size, true) + measure(b.right, size, true) + size / 2 > box.w) size--;
      if (size < b.min) return;
      if (b.left) texts.push({ text: b.left, x: box.x, y, size, bold: true });
      texts.push({ text: b.right, x: b.left ? box.x + box.w : box.x, y, size, bold: true, right: !!b.left });
      y += lineH(size) + GAP;
      return;
    }
    const fit = fitText(b.text, { w: box.w, h, max: b.max, min: b.min, lines: b.lines, bold: b.bold }, measure);
    if (!fit) return;
    for (const line of fit.lines) {
      texts.push({ text: line, x: box.x, y, size: fit.size, bold: b.bold });
      y += lineH(fit.size);
    }
    y += GAP;
  });
  // Centred in the column's height, so a short text doesn't hang at the top.
  const spare = Math.floor((box.y + box.h - (y - GAP)) / 2);
  return spare > 0 ? texts.map((t) => ({ ...t, y: t.y + spare })) : texts;
}

const spaced = (list: (Block | null)[]) => list.filter((b): b is Block => !!b);

// `modules`: the QR's squares a side. Tall labels: the name across the top, the code under it. Low
// ones (40 × 20 mm, the P15's tape): the code at the left, everything else beside it. 0: no code (a
// member can leave it off, Harel 2026-12-25), so the texts take its room and grow.
export function layoutSticker(c: StickerContent, w: number, h: number, modules: number, measure: Measure): StickerLayout {
  const cells = modules + 2 * QUIET;
  const grow = (max: number) => (modules ? max : Math.round(max * 1.4));
  const { title, words } = c.kind === "part" ? splitName(c.name) : { title: c.name, words: "" };
  // An item's name often says its size already: only what it doesn't.
  const spec = c.kind === "item" ? c.spec.split(" · ").filter((s) => s && !title.toLowerCase().includes(s.toLowerCase())).join(" · ") : "";
  const facts = (big: number): Block[] =>
    c.kind === "part"
      ? spaced([
          { left: c.version ?? "", right: `×${c.quantity}`, max: grow(big), min: 18 },
          words ? { text: words, max: grow(30), min: 16, lines: 2, bold: true } : null,
          c.place ? { text: c.place, max: grow(24), min: 15, lines: 2, bold: false } : null,
        ])
      : c.kind === "place"
        ? spaced([c.zone ? { text: c.zone, max: grow(34), min: 16, lines: 2, bold: false } : null])
        : spaced([spec ? { text: spec, max: grow(34), min: 16, lines: 3, bold: true } : null, c.category ? { text: c.category, max: grow(24), min: 15, lines: 2, bold: false } : null]);

  if (h >= 200) {
    const top = fitText(title, { w: w - 2 * PAD, h: grow(64), max: grow(46), min: 20, lines: 2, bold: true }, measure);
    const texts: TextOp[] = (top?.lines ?? []).map((text, i) => ({ text, x: PAD, y: PAD + i * lineH(top!.size), size: top!.size, bold: true }));
    const y = PAD + (top ? top.lines.length * lineH(top.size) : 0);
    const scale = Math.max(3, Math.min(h >= 320 ? 5 : 4, Math.floor((h - y) / cells)));
    const qr = modules ? { x: QUIET * scale, y: y + Math.floor((h - y - modules * scale) / 2), scale } : null;
    const x = modules ? cells * scale : PAD;
    return { w, h, qr, texts: [...texts, ...column(facts(56), { x, y: y + 4, w: w - x - PAD, h: h - y - 4 - PAD }, 1, measure)] };
  }
  const scale = Math.max(3, Math.min(4, Math.floor(h / cells)));
  const qr = modules ? { x: QUIET * scale, y: Math.floor((h - modules * scale) / 2), scale } : null;
  const x = modules ? cells * scale : PAD;
  const pad = h < 120 ? 2 : PAD;
  const box = { x, y: pad, w: w - x - pad, h: h - 2 * pad };
  return { w, h, qr, texts: column([{ text: title, max: grow(40), min: 14, lines: c.kind === "part" ? 2 : 3, bold: true }, ...facts(40)], box, 2, measure) };
}
