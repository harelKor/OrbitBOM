import type { Mesh } from "./mesh";

// A part picture's name: "h" and a hash of the part's own mesh, so it changes only when this part's
// shape or colour does (drawings and plate DXFs compare it to see whether they're out of date), or
// when it moved in its Part Studio: a drawing of that part gets the new name by itself (drawing/heal.ts).
// "g" was the same hash on a picture with a background: the pictures route redraws those, and moves
// drawings and fab locks from "g<hash>" to "h<hash>" since the part is the same (2026-12-21).
export async function meshRev(meshes: Mesh[]): Promise<string> {
  const parts: Uint8Array[] = [];
  for (const m of meshes) {
    parts.push(new Uint8Array(m.positions.buffer, m.positions.byteOffset, m.positions.byteLength));
    parts.push(new Uint8Array(m.indices.buffer, m.indices.byteOffset, m.indices.byteLength));
    if (m.appearance) parts.push(new TextEncoder().encode(JSON.stringify(m.appearance)));
  }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let o = 0;
  for (const p of parts) {
    all.set(p, o);
    o += p.byteLength;
  }
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", all));
  return `h${[...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
