// What the page knows about the connection beyond navigator.onLine, for the bar at the bottom
// (OfflineSupport.tsx) on weak shop Wi-Fi:
// - `updated`: a save was refused because this page is from before the last deploy;
// - `slow`: a save has waited SLOW_SAVE_MS for its answer;
// - `behind`: the page couldn't be read again yet after a save that went through ("saved"), or
//   after one whose answer was lost ("unsure").
export type Connection = { updated: boolean; slow: boolean; behind: false | "saved" | "unsure" };

export const SLOW_SAVE_MS = 5000;
const FINE: Connection = { updated: false, slow: false, behind: false };
let now = FINE;
const listeners = new Set<() => void>();

export const connection = () => now;
export const connectionOnServer = () => FINE;
export function onConnection(cb: () => void) {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}
export function setConnection(change: Partial<Connection>) {
  const next = { ...now, ...change };
  if (next.updated === now.updated && next.slow === now.slow && next.behind === now.behind) return;
  now = next;
  for (const cb of listeners) cb();
}

// Next's error for a save from a page older than the server's code.
export const isOldPage = (err: unknown) => err instanceof Error && /server action .*not found|failed to find server action/i.test(err.message);

// The browser asks before closing or reloading a page whose save has no answer yet.
const askFirst = (e: BeforeUnloadEvent) => e.preventDefault();
let waiting = 0;

export async function trackSave<T>(save: Promise<T>): Promise<T> {
  if (++waiting === 1 && typeof window !== "undefined") window.addEventListener("beforeunload", askFirst);
  const timer = setTimeout(() => setConnection({ slow: true }), SLOW_SAVE_MS);
  try {
    return await save;
  } finally {
    clearTimeout(timer);
    if (--waiting === 0) {
      if (typeof window !== "undefined") window.removeEventListener("beforeunload", askFirst);
      setConnection({ slow: false });
    }
  }
}

// Whether the server answers right now, database included. A Wi-Fi sign-in page answers too, with
// something else.
export async function serverAnswers(): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  try {
    const res = await fetch("/api/ready", { cache: "no-store", signal: AbortSignal.timeout(8000) });
    return res.ok && ((await res.json()) as { ready?: boolean }).ready === true;
  } catch {
    return false;
  }
}
