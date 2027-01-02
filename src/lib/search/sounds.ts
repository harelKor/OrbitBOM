// How a word sounds, the same in Hebrew and English letters: members' names (lib/members/nameMatch.ts) and the
// search box ("קראקן" finds Kraken, lib/inventory/searchWords.ts).
const HEBREW: Record<string, string> = { ב: "b", ג: "g", ד: "d", ז: "z", ח: "k", ט: "t", כ: "k", ך: "k", ל: "l", מ: "m", ם: "m", נ: "n", ן: "n", ס: "s", פ: "p", ף: "p", צ: "ts", ץ: "ts", ק: "k", ר: "r", ש: "s", ת: "t" };
const hebrew = (s: string) => /[\u0590-\u05ff]/.test(s);

// A word as its consonants, the same for both alphabets: sounds written more than one way share a letter
// (b / v, k / c / ch / h, p / f, s / sh), vowels and the letters that stand for them go. Two letters can be
// either inside a word (ו in לוי and in נועם, h in Nahum and in Yonathan), so a word has up to two readings.
export function soundsOf(word: string): string[] {
  const w = word.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f\u0591-\u05c7'"׳״`’.]/g, "");
  const read = (spoken: boolean) => {
    const out = hebrew(w)
      ? [...w].map((c, i) => HEBREW[c] ?? (c === "ה" && i === 0 ? "k" : c === "י" && i === 0 ? "y" : c === "ו" && (i === 0 || spoken) ? "b" : /[a-z0-9]/.test(c) ? c : "")).join("")
      : w
          .replace(/sch|sh/g, "s")
          .replace(/tz|zz/g, "ts")
          .replace(/ph/g, "p")
          .replace(/ck|ch|kh|q|c/g, "k")
          .replace(/x/g, "ks")
          .replace(/[vw]/g, "b")
          .replace(/f/g, "p")
          .replace(/j/g, "g")
          .replace(spoken ? /h/g : /^h/, "k")
          .replace(/(?!^)[aeiouyh]/g, "")
          .replace(/^[aeiou]/, "");
    return out.replace(/(.)\1+/g, "$1");
  };
  return [...new Set([read(false), read(true)])].filter(Boolean);
}
