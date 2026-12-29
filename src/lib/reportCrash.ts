import { refusedReason } from "./refused";

// A page that crashed in the browser is told to the server (api/client-error), which otherwise never
// hears of it. Sent once per crash and page load, and a few at most: a page that crashes in a loop
// says so once. An error with a digest came from the server, which has it on record already.
const MOST = 5;
const sent = new Set<string>();

export function crashReport(error: unknown): { message: string } | null {
  if (typeof error === "object" && error !== null && "digest" in error && error.digest) return null;
  if (refusedReason(error)) return null;
  if (!(error instanceof Error)) return { message: String(error).slice(0, 500) };
  const where = (error.stack ?? "").split("\n").filter((l) => /^\s*at |@/.test(l)).slice(0, 4).map((l) => l.trim().slice(0, 200)).join(" | ");
  return { message: `${error.name}: ${error.message.slice(0, 500)}${where && ` | ${where}`}` };
}

export function reportCrash(error: unknown) {
  console.error(error);
  const report = crashReport(error);
  if (!report || sent.size >= MOST) return;
  const path = window.location.pathname;
  const key = `${path} ${report.message}`;
  if (sent.has(key)) return;
  sent.add(key);
  void fetch("/api/client-error", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...report, path }), keepalive: true }).catch(() => {});
}
