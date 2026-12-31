// A prototype's test card (Harel, 2026-12-31): what we asked it, what we changed first, what happened,
// a photo, and whether it works. Pure: the page, its action and the tests share it.

export const TEST_VERDICTS = ["works", "doesnt", "again"] as const;
export type TestVerdict = (typeof TEST_VERDICTS)[number];
export const VERDICT_LABEL: Record<TestVerdict, string> = { works: "Works", doesnt: "Doesn't", again: "Again" };
export const TEST_TEXT_MAX = 1000;

export type TestFields = { question: string; changed: string | null; result: string | null; verdict: TestVerdict | null; photoKey: string | null };
export type PrototypeTest = TestFields & { id: string; at: string; by: string | null; photoUrl: string | null };

const TEXTS = ["question", "changed", "result"] as const;

// What a save asks to write, checked and trimmed: only the fields it names, so two phones on one card
// don't undo each other. `isPhoto`: whether a key has the shape of a test's photo.
export function cleanTest(input: unknown, isPhoto: (key: string) => boolean): { set: Partial<TestFields> } | { error: string } {
  const bad = { error: "That test doesn't look right." };
  if (!input || typeof input !== "object") return bad;
  const raw = input as Record<string, unknown>;
  const set: Partial<TestFields> = {};
  for (const k of TEXTS) {
    if (raw[k] === undefined) continue;
    if (raw[k] !== null && typeof raw[k] !== "string") return bad;
    const text = ((raw[k] as string | null) ?? "").trim().slice(0, TEST_TEXT_MAX);
    if (k === "question") {
      if (!text) return { error: "Write what you want to find out." };
      set.question = text;
    } else set[k] = text || null;
  }
  if (raw.verdict !== undefined) {
    if (raw.verdict !== null && !TEST_VERDICTS.includes(raw.verdict as TestVerdict)) return bad;
    set.verdict = raw.verdict as TestVerdict | null;
  }
  if (raw.photoKey !== undefined) {
    if (raw.photoKey !== null && !(typeof raw.photoKey === "string" && isPhoto(raw.photoKey))) return bad;
    set.photoKey = raw.photoKey as string | null;
  }
  return { set };
}
