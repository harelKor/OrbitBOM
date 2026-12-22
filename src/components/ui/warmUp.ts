// Loads a window's code split off the shell (the part and item windows, audit 2026-11-25 X-5) in
// idle time after a page that can open it is up, so the first open rarely waits and the page's own
// start doesn't pay for it. Once per loader; skipped when the phone asks to save data (the window
// then loads on first open).
const started = new Set<() => Promise<unknown>>();
const AFTER_MS = 2500;

export function warmUp(load: () => Promise<unknown>) {
  if (started.has(load) || typeof window === "undefined") return;
  started.add(load);
  if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const run = () => void load().catch(() => started.delete(load));
  setTimeout(() => {
    if ("requestIdleCallback" in window) requestIdleCallback(run, { timeout: 5000 });
    else run();
  }, AFTER_MS);
}
