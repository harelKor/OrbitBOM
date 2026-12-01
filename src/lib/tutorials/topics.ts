import type { Tutorial } from "./types";

// Which tutorial the top bar's "?" opens: the one for the window that's open (a window calls
// `useHelpTopic`), else the one for the page, from each tutorial's `help` patterns (types.ts).
// A page nobody covers falls back to its parent path (/inventory/c/x → /inventory).

type Pattern = { tutorial: Tutorial; order: number; segments: string[]; query: [string, string | null][]; rest: boolean };

function parse(pattern: string): { segments: string[]; query: [string, string | null][]; rest: boolean } {
  const [path, qs = ""] = pattern.split("?");
  const segments = path.split("/").filter(Boolean);
  const rest = segments.at(-1) === "**";
  if (rest) segments.pop();
  const query = qs
    ? qs.split("&").map((p): [string, string | null] => {
        const [k, v] = p.split("=");
        return [k, v ?? null];
      })
    : [];
  return { segments, query, rest };
}

// Higher = more specific. null = no match.
function specificity(p: Pattern, segments: string[], query: URLSearchParams) {
  if (p.rest ? segments.length < p.segments.length : segments.length !== p.segments.length) return null;
  let score = p.rest ? 0 : 1;
  for (let i = 0; i < p.segments.length; i++) {
    if (p.segments[i] === "*") score += 1;
    else if (p.segments[i] === segments[i]) score += 10;
    else return null;
  }
  for (const [k, v] of p.query) {
    const got = query.get(k);
    if (got === null || (v !== null && got !== v)) return null;
    score += v === null ? 4 : 6;
  }
  return score;
}

export function makeTopics(tutorials: Tutorial[]) {
  const pages: Pattern[] = [];
  const windows = new Map<string, Tutorial>();
  tutorials.forEach((t, order) => {
    for (const h of t.help ?? []) {
      if (h.startsWith("window:")) {
        const key = h.slice("window:".length);
        if (!windows.has(key)) windows.set(key, t);
      } else pages.push({ tutorial: t, order, ...parse(h) });
    }
  });

  function forPage(pathname: string, search: string | URLSearchParams = ""): Tutorial | null {
    const query = typeof search === "string" ? new URLSearchParams(search) : search;
    const segments = pathname.split("/").filter(Boolean);
    for (let n = segments.length; n >= 0; n--) {
      const part = segments.slice(0, n);
      let best: Pattern | null = null;
      let bestScore = -1;
      for (const p of pages) {
        const s = specificity(p, part, n === segments.length ? query : new URLSearchParams());
        if (s !== null && (s > bestScore || (s === bestScore && best && p.order < best.order))) {
          best = p;
          bestScore = s;
        }
      }
      if (best) return best.tutorial;
    }
    return null;
  }

  return {
    forPage,
    forWindow: (key: string) => windows.get(key) ?? null,
    topic: (pathname: string, search: string | URLSearchParams, windowKey: string | null) => (windowKey && windows.get(windowKey)) || forPage(pathname, search),
  };
}
