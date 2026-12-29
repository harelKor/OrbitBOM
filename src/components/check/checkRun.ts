import { useSyncExternalStore } from "react";

// The Design check asked for from another place on the CAD page (the Integration board, Harel
// 2026-12-29): the check itself runs in DesignCheck, which has the loaded 3D model, and says here how
// far it is. One page, one check.
type Run = { asked: boolean; progress: { step: string; done: number; total: number } | null; failed: string | null; count: number };
const IDLE: Run = { asked: false, progress: null, failed: null, count: 0 };
let now = IDLE;
const heard = new Set<() => void>();
const set = (next: Partial<Run>) => {
  now = { ...now, ...next };
  heard.forEach((f) => f());
};

export const askCheck = () => set({ asked: true, failed: null });
// The board closed: one not started yet isn't waited for any more, and an old failure isn't shown again.
export const dropCheck = () => (now.asked || now.failed) && set({ asked: false, failed: null });
export const checkStarted = () => set({ asked: false, failed: null });
export const checkProgress = (progress: Run["progress"]) => set({ progress });
export const checkEnded = (failed: string | null = null) => set({ asked: false, progress: null, failed, count: now.count + (failed ? 0 : 1) });

const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
export const useCheckRun = () => useSyncExternalStore(listen, () => now, () => IDLE);
