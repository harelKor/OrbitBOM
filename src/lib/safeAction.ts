import { isOldPage, setConnection } from "./connection";
import { refusedReason } from "./refused";

// A server action called from a tap: a thrown error (offline, a dropped connection, a refused
// permission) comes back as `{ error }` instead of crashing the page, so the caller shows "Not
// saved" and its optimistic change drops when the transition ends. The failure keeps the answer's
// shape (its other fields unset), so callers read `r.url` or `r.id` as they would on the action's own.
// `dropped`: the request went out and no answer came, so it may have been saved.
export async function safeAction<T extends { error?: string }>(run: () => Promise<T>): Promise<(T & { dropped?: undefined }) | (Partial<T> & { error: string; dropped?: boolean })> {
  const offline = isOffline();
  try {
    return await run();
  } catch (err) {
    return { error: notSavedMessage(err), ...(!offline && lostAnswer(err) && { dropped: true }) } as Partial<T> & { error: string; dropped?: boolean };
  }
}

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;
const lostAnswer = (err: unknown) => err instanceof Error && /fetch|network|load failed|unexpected response/i.test(err.message);

export function notSavedMessage(err: unknown): string {
  if (isOldPage(err)) {
    setConnection({ updated: true }); // the bar with its Reload button
    return "Not saved: OrbitParts was updated. Reload the page and try again.";
  }
  const refused = refusedReason(err);
  if (refused) return refused;
  if (isOffline()) return "Not saved: you're offline.";
  const text = err instanceof Error && err.message && !/fetch|network|load failed|unexpected response|server components|production/i.test(err.message) ? ` ${err.message}` : "";
  return `Not saved.${text || " Check the connection and try again."}`;
}
