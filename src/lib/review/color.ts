// A part's Onshape colour against the inventory item its name matches (Harel, 2026-12-21: "if it
// has a color which doesn't fit the name of the cots/inventory item ... then probably the name is
// incorrect so suggest it like an in-house part"). Vendor parts keep their vendor's look (a black
// Kraken, a grey bearing), so a part named like one but painted another colour was most likely
// drawn by the team and named after what it replaces or fits.
//
// The item's colour comes from its name ("Black 2in wheel", "Red PLA", Hebrew words too), else
// from the parts already linked to it. Colours are compared loosely, by family: shades of black,
// grey and white count as one (renders and finishes blur them), other colours by hue.

export type Rgb = [number, number, number]; // 0-1, as the 3D model files keep it (mesh.ts)

type Family = "neutral" | "red" | "orange" | "yellow" | "green" | "blue" | "purple" | "pink";

const NAMES: Record<Exclude<Family, "neutral">, string> = { red: "red", orange: "orange", yellow: "yellow", green: "green", blue: "blue", purple: "purple", pink: "pink" };

function hsl([r, g, b]: Rgb) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}

const isNeutral = (c: Rgb) => {
  const { s, l } = hsl(c);
  return s < 0.18 || l < 0.12 || l > 0.93;
};

export function familyOf(c: Rgb): Family {
  if (isNeutral(c)) return "neutral";
  const { h } = hsl(c);
  if (h < 15 || h >= 340) return "red";
  if (h < 45) return "orange"; // brown too: a dark orange
  if (h < 70) return "yellow";
  if (h < 180) return "green"; // teal too
  if (h < 255) return "blue";
  if (h < 290) return "purple";
  return "pink";
}

// How a colour reads in a reason: "black", "light grey", "orange".
export function colorWord(c: Rgb): string {
  const f = familyOf(c);
  if (f !== "neutral") return NAMES[f];
  const { l } = hsl(c);
  return l < 0.2 ? "black" : l > 0.85 ? "white" : l > 0.6 ? "light grey" : "grey";
}

// Colour words in an item's name, as families. Hebrew has no word boundaries in \b, so its words
// are found anywhere.
const WORDS: [RegExp, Family[]][] = [
  [/\b(black|blk|white|gr[ae]y|silver)\b|שחור|לבן|אפור|כסוף/i, ["neutral"]],
  [/\bred\b|אדום/i, ["red", "pink"]],
  [/\borange\b|כתום/i, ["orange", "red", "yellow"]],
  [/\b(yellow|gold|brass)\b|צהוב|זהב|פליז/i, ["yellow", "orange"]],
  [/\bgreen\b|ירוק/i, ["green"]],
  [/\b(blue|navy|cyan)\b|כחול|תכלת/i, ["blue"]],
  [/\b(purple|violet)\b|סגול/i, ["purple", "blue", "pink"]],
  [/\b(pink|magenta)\b|ורוד/i, ["pink", "purple", "red"]],
];

export function namedFamilies(names: string[]): Set<Family> {
  const out = new Set<Family>();
  for (const [re, families] of WORDS) if (names.some((n) => re.test(n))) for (const f of families) out.add(f);
  return out;
}

// Two colours that could be the same part: both black / grey / white, or hues within 35°.
export function nearColor(a: Rgb, b: Rgb): boolean {
  const na = isNeutral(a);
  if (na || isNeutral(b)) return na && isNeutral(b);
  const d = Math.abs(hsl(a).h - hsl(b).h);
  return Math.min(d, 360 - d) <= 35;
}

// Why the part's colour doesn't fit the item, or null when it fits or nothing says. `names`: the
// item's name and aliases; `seen`: colours of other parts already linked to it.
export function colorClash(part: Rgb | null | undefined, names: string[], seen: Rgb[]): string | null {
  if (!part) return null;
  const named = namedFamilies(names);
  if (named.size) return named.has(familyOf(part)) ? null : `it's ${colorWord(part)}, not the colour in the item's name`;
  if (!seen.length || seen.some((c) => nearColor(c, part))) return null;
  const words = [...new Set(seen.map(colorWord))].slice(0, 3).join(" / ");
  return `it's ${colorWord(part)}, and the parts linked to it are ${words}`;
}
