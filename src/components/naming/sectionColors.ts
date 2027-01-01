import { MAX_GROUPS, type NamingDraft } from "@/lib/naming/code";

// Section colours for the docked 3D view (and Onshape's own model, app/onshape/panel/names) and the heads' dots:
// bright, full colours (Harel, 2026-12-22: "make the colors of the named parts brighter"), one hue a group; its
// sub-groups are shades of that hue, lighter and darker in turn, so neighbours differ ("different shades"). x00 a
// light steel blue, apart from the grey of parts not in the window.
const HUES = [212, 28, 145, 355, 275, 188, 320, 85, 48];
const SHADES = [14, -12, 26, -22, 7, -6, 20, -17, 32]; // lightness steps from the group's
const LOOSE_COLOR = "#8fb3ff";
const hsl = (h: number, s: number, l: number) => {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const ch = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, "0");
  };
  return `#${ch(0)}${ch(8)}${ch(4)}`;
};
export const sectionColor = (gi: number | null, si: number | null) =>
  gi === null ? LOOSE_COLOR : hsl(HUES[gi % HUES.length], 100, Math.max(32, Math.min(84, 60 + (si === null ? 0 : SHADES[si % SHADES.length]))));

// Every placed part's colour.
export function partColors(draft: NamingDraft): Record<string, string> {
  const out: Record<string, string> = {};
  draft.loose.forEach((id) => (out[id] = sectionColor(null, null)));
  draft.groups.slice(0, MAX_GROUPS).forEach((g, gi) => {
    g.parts.forEach((id) => (out[id] = sectionColor(gi, null)));
    g.subs.slice(0, MAX_GROUPS).forEach((sub, si) => sub.parts.forEach((id) => (out[id] = sectionColor(gi, si))));
  });
  return out;
}
