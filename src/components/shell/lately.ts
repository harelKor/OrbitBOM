// The parts, items and systems this device opened last, newest first: the search box offers them
// before anything is typed. Kept in the browser only.
export type Recent = { kind: "part" | "item"; id: string; name: string } | { kind: "system"; id: string; name: string; robotId: string };

const KEY = "orbit-lately";
const MOST = 6;

export const withNewest = (list: Recent[], r: Recent): Recent[] => [r, ...list.filter((x) => x.id !== r.id)].slice(0, MOST);

const ok = (r: Partial<Recent & { robotId: string }> | null): r is Recent =>
  !!r && !!r.id && !!r.name && (r.kind === "part" || r.kind === "item" || (r.kind === "system" && !!r.robotId));

export function readLately(): Recent[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter(ok).slice(0, MOST) : [];
  } catch {
    return [];
  }
}

export function remember(r: Recent) {
  try {
    localStorage.setItem(KEY, JSON.stringify(withNewest(readLately(), r)));
  } catch {}
}
