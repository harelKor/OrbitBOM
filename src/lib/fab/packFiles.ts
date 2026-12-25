export type PackPart = { name: string; bytes: Uint8Array; pdf?: Uint8Array | null };

// A factory pack's files by their place in the zip; same names never overwrite each other. With
// `folders`, each part gets one of its own holding its CAD file and its drawing. Pure.
export function packFiles(parts: PackPart[], folders: boolean): [string, Uint8Array][] {
  const taken = new Set<string>();
  return parts.flatMap(({ name, bytes, pdf }): [string, Uint8Array][] => {
    let own = name;
    // Zips are opened on Windows, where names differing only in capitals are the same.
    for (let n = 2; taken.has(own.toLowerCase()); n++) own = name.replace(/(\.[^.]+)$/, ` (${n})$1`);
    taken.add(own.toLowerCase());
    if (!folders) return [[own, bytes]];
    const base = own.replace(/\.[^.]+$/, "");
    return [[`${base}/${own}`, bytes], ...(pdf ? [[`${base}/${base}.pdf`, pdf] as [string, Uint8Array]] : [])];
  });
}
