// Which member a picture's file name is ("Dana Kornfeld.jpg" for דנה קורנפלד), for Add pictures on Members
// (Harel, 2027-01-02). Names are written in Hebrew or in English, and a few members go by a first name
// alone, so both are read as their consonants. Pure; an admin sees every match before it's saved.
import { soundsOf } from "@/lib/search/sounds";

const wordsOf = (name: string) => name.replace(/[_\-.()\d]+/g, " ").trim().split(/\s+/).filter(Boolean);

function far(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// How alike two words sound, 0 to 1.
function alike(a: string, b: string): number {
  if (a.toLowerCase() === b.toLowerCase()) return 1;
  const one = (x: string, y: string) => {
    if (x === y) return x.length > 1 ? 0.95 : 0.6;
    const most = Math.max(x.length, y.length);
    const d = far(x, y);
    return d === 1 && most >= 4 ? 0.75 : d === 2 && most >= 7 ? 0.65 : 0;
  };
  return Math.max(0, ...soundsOf(a).flatMap((x) => soundsOf(b).map((y) => one(x, y))));
}

// How alike two full names are, 0 to 1: the first names must be, and the last ones too where both have one.
export function nameScore(a: string, b: string): number {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  if (!x.length || !y.length) return 0;
  const first = alike(x[0], y[0]);
  if (!first) return 0;
  if (x.length === 1 || y.length === 1) return first * 0.6;
  // Any last word of one with any of the other: middle names are written by some and not by others.
  const last = Math.max(...x.slice(1).flatMap((p) => y.slice(1).map((q) => alike(p, q))));
  return last ? (first + last) / 2 : 0;
}

// The member each name is, or null when none is, or two are as good.
export function matchNames(names: string[], members: { id: string; name: string }[]): (string | null)[] {
  const scores = names.map((n) => members.map((m) => nameScore(n, m.name)));
  return names.map((_, i) => {
    const best = Math.max(0, ...scores[i]);
    if (best < 0.5) return null;
    const hits = scores[i].flatMap((s, j) => (s >= best - 0.05 ? [j] : []));
    if (hits.length !== 1) return null;
    // Another picture fits that member better, or just as well ("dana" with two Danas).
    return scores.some((row, k) => k !== i && row[hits[0]] >= best) ? null : members[hits[0]].id;
  });
}
