// Rename in Onshape, a few parts per server action (audit 2026-12-20 Q11): browsers run server
// actions one at a time, so one call for hundreds of parts held every other save on the tab until
// it ended. 25 a call, progress after each, and a stop (out of calls, not connected, offline) keeps
// the count of what was done. Pure: the buttons pass the server action in.

import type { NamingResult } from "@/app/(app)/naming-actions";

export const RENAME_CHUNK = 25;

export type RenameRun = { total: number; renamed: number; failed: { id: string; name: string; why: string }[]; stopped?: string };

export async function renameInChunks(ids: string[], send: (ids: string[]) => Promise<NamingResult>, onProgress?: (renamed: number, total: number) => void): Promise<RenameRun> {
  const run: RenameRun = { total: ids.length, renamed: 0, failed: [] };
  for (let i = 0; i < ids.length; i += RENAME_CHUNK) {
    const r = await send(ids.slice(i, i + RENAME_CHUNK));
    run.renamed += r.renamed ?? 0;
    run.failed.push(...(r.failed ?? []));
    // An error of the call itself (offline, no permission) or a stop inside it: the rest would
    // fail the same way.
    const stop = r.error ?? r.stopped;
    if (stop) {
      run.stopped = stop;
      break;
    }
    onProgress?.(run.renamed, run.total);
  }
  return run;
}

// The toast after a run: its text, and whether it's a failure.
export function renameSummary(run: RenameRun): { text: string; bad: boolean } {
  const { renamed, failed, stopped, total } = run;
  if (stopped) return { text: renamed ? `Renamed ${renamed} of ${total} in Onshape, then stopped: ${stopped}` : stopped, bad: true };
  if (renamed && failed.length) return { text: `Renamed ${renamed} in Onshape; ${failed.length} couldn't be renamed: ${failed[0].why}`, bad: true };
  if (renamed) return { text: `Renamed ${renamed} in Onshape. The BOM shows it after the next Update BOM.`, bad: false };
  if (failed.length) return { text: failed[0].why, bad: true };
  return { text: "Nothing needed renaming in Onshape.", bad: false };
}
