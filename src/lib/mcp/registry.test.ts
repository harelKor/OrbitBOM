import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/review/review", () => ({ logAiAction: vi.fn(async () => {}) }));
process.env.MCP_SECRET = "test-secret";
process.env.DATABASE_URL ??= "postgres://test@localhost:5432/test";
const { afterSaved, write, callTool } = await import("./registry");
const { z } = await import("zod");

const { logAiAction } = await import("@/lib/review/review");
const member = { id: "00000000-0000-0000-0000-000000000001", isAdmin: false, team: null } as never;
const input = z.object({ n: z.number() });
const preview = async (tool: string) => ((await callTool(tool, { n: 1, ai_name: "Test" }, { member })) as { confirm_token: string }).confirm_token;

// A write tool's confirm_token applies once (audit 2026-12-20 Q1): a retry or a double send with
// the same token is refused instead of applying the change twice.
it("refuses a second apply with the same confirm_token", async () => {
  const apply = vi.fn(async () => ({ ok: true }));
  write("test_once", { cap: "member", destructive: false }, "Test.", input, async () => ({ count: 1, preview: {}, apply }));
  const args = { n: 1, ai_name: "Test", confirm_token: await preview("test_once") };
  await expect(callTool("test_once", args, { member })).resolves.toEqual({ ok: true });
  await expect(callTool("test_once", args, { member })).rejects.toThrow("already used");
  expect(apply).toHaveBeenCalledTimes(1);
});

// A failure can come after some of it was saved, so the same token never runs it again.
it("needs a new preview after a failed apply, and logs one that stopped part-way", async () => {
  const apply = vi.fn(async () => {
    throw new Error("database down");
  });
  write("test_fails", { cap: "member", destructive: false }, "Test.", input, async () => ({ count: 1, summary: "Two steps", preview: {}, inSteps: { batchId: "b1" }, apply }));
  const args = { n: 1, ai_name: "Test", confirm_token: await preview("test_fails") };
  vi.mocked(logAiAction).mockClear();
  await expect(callTool("test_fails", args, { member })).rejects.toThrow("database down");
  await expect(callTool("test_fails", args, { member })).rejects.toThrow("already used");
  expect(apply).toHaveBeenCalledTimes(1);
  expect(vi.mocked(logAiAction).mock.calls.map(([l]) => [l.batchId, l.summary])).toEqual([["b1", "Stopped part-way: Two steps"]]);
});

it("refuses to apply what changed since the preview", async () => {
  let state = "5 on the shelf";
  const apply = vi.fn(async () => ({}));
  write("test_state", { cap: "member", destructive: false }, "Test.", input, async () => ({ count: 1, preview: {}, state, apply }));
  const confirm_token = await preview("test_state");
  state = "4 on the shelf";
  await expect(callTool("test_state", { n: 1, ai_name: "Test", confirm_token }, { member })).rejects.toThrow("has changed since");
  expect(apply).not.toHaveBeenCalled();
});

it("doesn't turn a saved change into an error when the work after it fails", async () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await afterSaved(async () => Promise.reject(new Error("x")))).toBe(0);
  expect(await afterSaved(async () => 3)).toBe(3);
  quiet.mockRestore();
});

it("holds one link to its calls a minute, others not", async () => {
  const { CALLS_A_MINUTE, underCallLimit } = await import("./tokens");
  for (let i = 0; i < CALLS_A_MINUTE; i++) expect(underCallLimit("a", 1000)).toBe(true);
  expect(underCallLimit("a", 2000)).toBe(false);
  expect(underCallLimit("b", 2000)).toBe(true);
  expect(underCallLimit("a", 61_001)).toBe(true);
});
