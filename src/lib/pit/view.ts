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

// The section a list opens at: the first with something left to tick, starting after `from` and going
// round. Null when all is ticked.
type Ticked = { section: string | null; ticks: Partial<Record<Stage, unknown>> };
export const keyOf = (section: string | null) => section ?? "";
export function nextLeft(lines: readonly Ticked[], stage: Stage, from?: string): string | null {
  const sections = bySection(lines);
  const at = from === undefined ? 0 : sections.findIndex((s) => keyOf(s.name) === from) + 1;
  const next = [...sections.slice(at), ...sections.slice(0, at)].find((s) => s.lines.some((l) => !l.ticks[stage]));
  return next ? keyOf(next.name) : null;
}

// Search: every word typed is in the line's name or box (not its section: "glue" would list the oil too).
export function finds(line: { name: string; box: string | null }, query: string): boolean {
  const text = `${line.name} ${line.box ?? ""}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((w) => text.includes(w));
}

// What a stage asks about: only what was packed can come back. Lines never packed stayed home.
export const atStage = <T extends { ticks: Partial<Record<Stage, unknown>> }>(lines: readonly T[], stage: Stage): T[] => (stage === "back" ? lines.filter((l) => l.ticks.packed || l.ticks.back) : [...lines]);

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

// The lines a scanned item stands for (the Pit's Scan, Harel 2026-12-31): linked to it, else typed by
// hand with its name.
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const linesOfItem = <T extends { itemId: string | null; partId: string | null; name: string }>(lines: readonly T[], item: { id: string; name: string }) =>
  lines.filter((l) => l.itemId === item.id || (!l.itemId && !l.partId && same(l.name, item.name)));
