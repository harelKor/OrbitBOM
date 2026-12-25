import type { Stage } from "./stages";

// How the Pit page and its printed list lay lines out. Pure.

export type Section<T> = { name: string | null; lines: T[] };

// Lines under their headings, headings in the order they first appear; lines with none come last.
export function bySection<T extends { section: string | null }>(lines: readonly T[]): Section<T>[] {
  const out = new Map<string | null, T[]>();
  for (const l of lines) {
    const under = out.get(l.section);
    if (under) under.push(l);
    else out.set(l.section, [l]);
  }
  const sections = [...out].map(([name, under]) => ({ name, lines: under }));
  return [...sections.filter((s) => s.name !== null), ...sections.filter((s) => s.name === null)];
}

export const ticked = (lines: readonly { ticks: Partial<Record<Stage, unknown>> }[], stage: Stage) => lines.reduce((n, l) => n + (l.ticks[stage] ? 1 : 0), 0);

// An event's robot, and how many of its parts need spares.
export type PitRobot = { id: string; name: string; spares: boolean; needs: number };

// The robot a new event starts with: one whose parts need spares, the one being worked on first
// (Harel, 2026-12-25: it took the newest Robot A, so another one's spares never showed).
export function robotFor(robots: readonly PitRobot[], current: string | null): string | null {
  const first = (ok: (r: PitRobot) => boolean) => robots.find((r) => r.id === current && ok(r)) ?? robots.find(ok);
  return (first((r) => r.needs > 0) ?? first((r) => r.spares))?.id ?? null;
}

// The values already typed in a field, for its suggestions.
export const typed = (values: readonly (string | null)[]) => [...new Set(values.filter((v): v is string => !!v))];
