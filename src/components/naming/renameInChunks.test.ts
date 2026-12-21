import { describe, expect, it, vi } from "vitest";
import type { NamingResult } from "@/app/(app)/naming-actions";
import { RENAME_CHUNK, renameInChunks, renameSummary } from "./renameInChunks";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

describe("renameInChunks", () => {
  it("sends 25 ids a call and reports progress after each", async () => {
    const send = vi.fn(async (chunk: string[]): Promise<NamingResult> => ({ renamed: chunk.length, failed: [] }));
    const progress = vi.fn();
    const run = await renameInChunks(ids(60), send, progress);
    expect(RENAME_CHUNK).toBe(25);
    expect(send.mock.calls.map(([c]) => c.length)).toEqual([25, 25, 10]);
    expect(send.mock.calls[1][0][0]).toBe("p25");
    expect(progress.mock.calls).toEqual([
      [25, 60],
      [50, 60],
      [60, 60],
    ]);
    expect(run).toEqual({ total: 60, renamed: 60, failed: [] });
    expect(renameSummary(run)).toEqual({ text: "Renamed 60 in Onshape. The BOM shows it after the next Update BOM.", bad: false });
  });

  it("stops at the first out-of-calls answer and keeps the count", async () => {
    const answers: NamingResult[] = [
      { renamed: 24, failed: [{ id: "x", name: "Plate", why: "Your Onshape account can't edit that document." }] },
      { renamed: 3, failed: [], stopped: "The team is out of Onshape calls for today." },
      { renamed: 25, failed: [] },
    ];
    const send = vi.fn(async () => answers.shift()!);
    const run = await renameInChunks(ids(120), send);
    expect(send).toHaveBeenCalledTimes(2);
    expect(run).toMatchObject({ total: 120, renamed: 27, stopped: "The team is out of Onshape calls for today." });
    expect(run.failed).toHaveLength(1);
    expect(renameSummary(run)).toEqual({ text: "Renamed 27 of 120 in Onshape, then stopped: The team is out of Onshape calls for today.", bad: true });
  });

  it("stops when the call itself fails (offline, not connected) and says only why when nothing went", async () => {
    const send = vi.fn(async (): Promise<NamingResult> => ({ error: "Connect Onshape on your profile first." }));
    const run = await renameInChunks(ids(30), send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(renameSummary(run)).toEqual({ text: "Connect Onshape on your profile first.", bad: true });
  });

  it("goes on past parts that fail one by one", async () => {
    const send = vi.fn(async (chunk: string[]): Promise<NamingResult> => ({ renamed: chunk.length - 1, failed: [{ id: chunk[0], name: "Spacer", why: "Onshape couldn't find the part in its workspace." }] }));
    const run = await renameInChunks(ids(30), send);
    expect(send).toHaveBeenCalledTimes(2);
    expect(renameSummary(run)).toEqual({ text: "Renamed 28 in Onshape; 2 couldn't be renamed: Onshape couldn't find the part in its workspace.", bad: true });
    expect(renameSummary({ total: 1, renamed: 0, failed: run.failed.slice(0, 1) })).toEqual({ text: "Onshape couldn't find the part in its workspace.", bad: true });
    expect(renameSummary({ total: 2, renamed: 0, failed: [] }).bad).toBe(false);
  });
});
