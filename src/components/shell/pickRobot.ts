// The project the app points at when the page doesn't say: the first of these ids the member may
// open, else the Build Team's own (Harel, 2026-12-23), else the newest that isn't in Old.
export function pickRobot<R extends { id: string; folder: string | null; locked?: boolean; auto?: boolean }>(robots: readonly R[], ...ids: (string | null | undefined)[]): R | null {
  for (const id of ids) {
    const robot = id ? robots.find((r) => r.id === id && !r.locked) : undefined;
    if (robot) return robot;
  }
  return robots.find((r) => r.auto) ?? robots.find((r) => !r.locked && r.folder !== "old") ?? null;
}
