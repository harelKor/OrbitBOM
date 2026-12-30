import { holds, type QaAnswer, type QaLine } from "./checklist";

// A half-done QA's answers, kept on this device, so closing the window (or a phone that sleeps)
// doesn't start it over. Only for the same QA: `round` (PartQa) changes with the release, the shape,
// the stage, the pieces and every QA saved for the part, so a part made again always starts empty.
// Each answer keeps the line as it read then (`seen`): one whose size or tolerance changed since is
// asked again.

const PREFIX = "orbit:qa:";
const DAY = 24 * 60 * 60 * 1000;
const memory = new Map<string, string>(); // no storage (private window): kept for the visit

type Kept = { round: string; at: number; answers: Record<string, QaAnswer> };

function parse(text: string | null | undefined): Kept | null {
  try {
    const k = JSON.parse(text ?? "") as Kept;
    if (typeof k?.round !== "string" || typeof k.at !== "number" || typeof k.answers !== "object" || !k.answers) return null;
    return { ...k, answers: Object.fromEntries(Object.entries(k.answers).filter(([, a]) => typeof a?.pass === "boolean").map(([key, a]) => [key, { pass: a.pass, ...(typeof a.seen === "string" ? { seen: a.seen } : {}) }])) };
  } catch {
    return null;
  }
}

function read(key: string): string | null {
  const mine = memory.get(key);
  if (mine != null) return mine;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function forgetAnswers(partId: string) {
  memory.delete(PREFIX + partId);
  try {
    localStorage.removeItem(PREFIX + partId);
  } catch {
    // Nothing kept there.
  }
}

// `lines`: the checklist now; an answer to a line that's gone, or that reads otherwise now, isn't one.
export function keptAnswers(partId: string, round: string, lines: Pick<QaLine, "key" | "text" | "nominal">[], now = Date.now()): { answers: Record<string, QaAnswer>; at: string } | null {
  dropOld(now);
  const k = parse(read(PREFIX + partId));
  if (!k) return null;
  if (k.round !== round || now - k.at > DAY) {
    forgetAnswers(partId);
    return null;
  }
  const answers = Object.fromEntries(lines.flatMap((l) => (holds(l, k.answers[l.key]) ? [[l.key, k.answers[l.key]]] : [])));
  return Object.keys(answers).length ? { answers, at: new Date(k.at).toISOString() } : null;
}

export function keepAnswers(partId: string, round: string, answers: Record<string, QaAnswer>, now = Date.now()) {
  if (!Object.keys(answers).length) return forgetAnswers(partId);
  const text = JSON.stringify({ round, at: now, answers } satisfies Kept);
  memory.set(PREFIX + partId, text);
  try {
    localStorage.setItem(PREFIX + partId, text);
  } catch {
    // Kept in memory.
  }
}

// Other parts' answers nobody came back to.
function dropOld(now: number) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const k = parse(localStorage.getItem(key));
      if (!k || now - k.at > DAY) localStorage.removeItem(key);
    }
  } catch {
    // No storage.
  }
}
