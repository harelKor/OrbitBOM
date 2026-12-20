// Places, codes and colours of the Assembly page. Sub-assemblies are made by the team on the page
// (Harel, 2026-12-20), no longer read from part numbers: each has a code that steps point at,
// "42" for ones from the part-number days and "n1", "n2"… for new ones.

// A sub-assembly's code (assembly_subs.code).
export const SUB_CODE = /^[a-z0-9]{1,8}$/;

// The code a new sub-assembly gets: "n" and one more than the highest "n" code taken.
export function nextCode(taken: Iterable<string>): string {
  let max = 0;
  for (const c of taken) {
    const m = c.match(/^n(\d{1,6})$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `n${max + 1}`;
}

// A stable colour per code (the same sub-assembly is always the same colour, Harel 2026-11-10):
// hues spread by the golden angle, so neighbours (42, 43 or n1, n2) look clearly different.
export function subColor(code: string): string {
  const made = code.match(/^n(\d+)$/);
  const n = made ? Number(made[1]) : Number(code) || [...code].reduce((a, c) => a * 31 + c.charCodeAt(0), 0);
  return hueColor(n);
}

// A system's colour on the robot's 3D, by its place in the list.
export const systemColor = (index: number) => hueColor(index * 3 + 1);

function hueColor(n: number) {
  return hslHex((n * 137.508) % 360, 0.68, 0.56);
}

function hslHex(h: number, s: number, l: number) {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return `#${[f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`;
}

// The place a step list belongs to: the robot's own column (systemId null, Harel 2026-12-20), a
// system's own column, or one sub-assembly in it.
export type Place = { systemId: string | null; sub: string | null };
export const ROBOT: Place = { systemId: null, sub: null };
export const placeKey = (p: Place) => (!p.systemId ? "robot" : p.sub ? `${p.systemId}:${p.sub}` : p.systemId);
export function parsePlace(at: string | null | undefined): Place | null {
  const m = at?.match(/^([0-9a-f-]{36})(?::([a-z0-9]{1,8}))?$/i);
  return m ? { systemId: m[1].toLowerCase(), sub: m[2]?.toLowerCase() ?? null } : null;
}
