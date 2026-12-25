// The Limits window's numbers as people type them (Harel's kickoff list, 2026-12-25): "115", "78 in",
// "1,200", in pounds and inches or in kilograms and millimetres. Kept in kg and mm.

export type LimitUnits = "us" | "si";
export type Quantity = "weight" | "length";

const TO_KG: Record<string, number> = { kg: 1, kgs: 1, g: 0.001, lb: 0.45359237, lbs: 0.45359237, pound: 0.45359237, pounds: 0.45359237 };
const TO_MM: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, inch: 25.4, inches: 25.4, '"': 25.4, "″": 25.4, ft: 304.8, feet: 304.8, "'": 304.8 };
const MOST = { weight: 1000, length: 100000 };

export const unitOf = (q: Quantity, units: LimitUnits) => (q === "weight" ? (units === "us" ? "lb" : "kg") : units === "us" ? "in" : "mm");
const factor = (q: Quantity, unit: string) => (q === "weight" ? TO_KG : TO_MM)[unit];

// kg or mm; null when empty (no limit), undefined when it can't be read.
export function readLimit(text: string, q: Quantity, units: LimitUnits): number | null | undefined {
  const s = text.trim().toLowerCase();
  if (!s) return null;
  const m = /^(\d[\d,]*(?:\.\d+)?|\.\d+)\s*([a-z]+|["″'])?\.?$/.exec(s);
  if (!m) return undefined;
  // "1,200" is twelve hundred, "1,5" one and a half; "12,34,5" is neither.
  let digits = m[1];
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(digits)) digits = digits.replaceAll(",", "");
  else if (/^\d+,\d+$/.test(digits)) digits = digits.replace(",", ".");
  const f = factor(q, m[2] ?? unitOf(q, units));
  const n = Number(digits) * (f ?? NaN);
  return n > 0 && n <= MOST[q] ? Math.round(n * 1000) / 1000 : undefined;
}

export function writeLimit(value: number | null | undefined, q: Quantity, units: LimitUnits): string {
  if (value == null) return "";
  const n = value / factor(q, unitOf(q, units));
  return String(Number(n.toFixed(units === "us" ? (q === "weight" ? 1 : 2) : 2)));
}
