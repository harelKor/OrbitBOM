// Draws the mats Scan measures on, as PDFs to print: public/scan/mat-A4.pdf and mat-A3.pdf, from src/lib/scan/mat.ts.
// Lines and squares, no picture, so they come out sharp at any size. Run again after a change there:
//   npx tsx scripts/scan-mat.ts
import { writeFileSync } from "node:fs";
import { BLACK, CELLS, CODES, MAT_COLOUR, MATS, type Mat } from "../src/lib/scan/mat";

const PT = 72 / 25.4; // points to a mm
const rgb = (hex: string) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(4)).join(" ");

function draw(m: Mat): string {
  const out: string[] = [];
  // PDF counts up from the bottom.
  const box = (x: number, y: number, w: number, h: number) => `${(x * PT).toFixed(3)} ${((m.h - y - h) * PT).toFixed(3)} ${(w * PT).toFixed(3)} ${(h * PT).toFixed(3)} re f`;
  const paint = (colour: string) => out.push(`${colour} rg`);
  paint(rgb(MAT_COLOUR));
  out.push(box(0, 0, m.w, m.h));
  m.at.forEach(([x, y], n) => {
    const side = m.tag * BLACK;
    const edge = (m.tag - side) / 2;
    const cell = side / CELLS;
    paint("1 1 1");
    out.push(box(x, y, m.tag, m.tag));
    paint("0 0 0");
    out.push(box(x + edge, y + edge, side, side));
    paint("1 1 1");
    // Neighbouring white squares are one box, or a hairline shows between them.
    for (let r = 0; r < 6; r++)
      for (let c = 0; c < 6; c++) {
        if (CODES[m.first + n][r * 6 + c] !== "1") continue;
        const from = c;
        while (c < 5 && CODES[m.first + n][r * 6 + c + 1] === "1") c++;
        out.push(box(x + edge + cell * (1 + from), y + edge + cell * (1 + r), cell * (c - from + 1), cell));
      }
  });
  const { x, y, w, h } = m.line;
  paint("1 1 1");
  out.push(box(x, y, w, h));
  paint("0 0 0");
  out.push(box(x + 3, y + h - 3.1, 100, 0.2), box(x + 2.9, y + h - 5, 0.2, 4), box(x + 102.9, y + h - 5, 0.2, 4));
  const text = `Scan mat ${m.id}. Print at 100%: this line is 100 mm`;
  out.push(`BT /F 9 Tf ${((x + 14) * PT).toFixed(2)} ${((m.h - y - h + 4.6) * PT).toFixed(2)} Td (${text}) Tj ET`);
  return out.join("\n");
}

function pdf(m: Mat): Buffer {
  const body = draw(m);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${(m.w * PT).toFixed(3)} ${(m.h * PT).toFixed(3)}] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>`,
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let file = "%PDF-1.4\n";
  const at = objects.map((o, i) => {
    const from = file.length;
    file += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return from;
  });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(file, "latin1");
}

for (const m of MATS) {
  writeFileSync(`public/scan/mat-${m.id}.pdf`, pdf(m));
  console.log(`public/scan/mat-${m.id}.pdf`);
}
