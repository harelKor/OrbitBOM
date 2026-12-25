// A PDF of pictures, one JPEG filling each page: a drawing, a sheet of stickers. `pt` = the page's
// size in points (72 an inch).
export const pdfOfJpegs = (pages: { jpeg: Uint8Array; px: [number, number] }[], pt: [number, number]): Blob => pdfOfPictures(pages.map(({ jpeg, px }) => ({ data: jpeg, filter: "DCTDecode", px })), pt);

// `data`: a JPEG (DCTDecode), or zlib-packed RGB bytes (FlateDecode).
export function pdfOfPictures(pages: { data: Uint8Array; filter: "DCTDecode" | "FlateDecode"; px: [number, number] }[], pt: [number, number]): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const add = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? enc.encode(part) : part;
    chunks.push(bytes);
    size += bytes.length;
  };
  const obj = (n: number, body: string) => {
    offsets[n] = size;
    add(`${n} 0 obj\n${body}\nendobj\n`);
  };
  const content = `q ${pt[0]} 0 0 ${pt[1]} 0 0 cm /Im0 Do Q`;
  const at = (i: number) => 3 + i * 3; // each page's three objects: the page, its picture, its drawing
  add("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${at(i)} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  pages.forEach(({ data, filter, px }, i) => {
    const n = at(i);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt[0]} ${pt[1]}] /Resources << /XObject << /Im0 ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    offsets[n + 1] = size;
    add(`${n + 1} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${px[0]} /Height ${px[1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${filter} /Length ${data.length} >>\nstream\n`);
    add(data);
    add("\nendstream\nendobj\n");
    obj(n + 2, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  const xref = size;
  const count = offsets.length;
  add(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  add(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}
