import type { Instrumentation } from "next";

// Every server error Next catches (a page, a route handler, a server action, the proxy) is kept
// in app_errors (src/lib/health/appErrors.ts), so a failure is on record and /api/cron/health
// flags a burst. Node only: the database client doesn't run on the edge.
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined;
  const { recordAppError } = await import("@/lib/health/appErrors");
  await recordAppError({ message, digest, path: request.path, method: request.method, kind: context.routeType });
};
