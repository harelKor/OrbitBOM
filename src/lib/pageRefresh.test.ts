import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pageRefresher } from "./pageRefresh";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const setup = () => {
  const s = { up: true, behind: false as false | string, refreshes: 0, held: 0 };
  const r = pageRefresher({ answers: async () => s.up, behind: (on) => void (s.behind = on) });
  const tap = () => r.afterBurst(() => void s.refreshes++, () => void s.held++);
  return { s, r, tap };
};

describe("pageRefresher", () => {
  it("refreshes once for a burst of taps", async () => {
    const { s, tap } = setup();
    const taps = [tap(), tap(), tap()];
    await vi.advanceTimersByTimeAsync(700);
    await Promise.all(taps);
    expect(s).toMatchObject({ refreshes: 1, held: 0, behind: false });
  });

  it("keeps every count and leaves the page alone while the server doesn't answer, then refreshes", async () => {
    const { s, tap } = setup();
    s.up = false;
    const taps = [tap(), tap()];
    await vi.advanceTimersByTimeAsync(700);
    await Promise.all(taps);
    expect(s).toMatchObject({ refreshes: 0, held: 2, behind: "saved" });
    await vi.advanceTimersByTimeAsync(3000);
    expect(s.refreshes).toBe(0);
    s.up = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(s).toMatchObject({ refreshes: 1, behind: false });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.refreshes).toBe(1);
  });

  it("doesn't call a save whose answer was lost saved", async () => {
    const { s, r } = setup();
    s.up = false;
    r.whenUp(() => void s.refreshes++);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.behind).toBe("unsure");
    s.up = true;
    await vi.advanceTimersByTimeAsync(3000);
    expect(s).toMatchObject({ refreshes: 1, behind: false });
  });

  it("tries at once when the network comes back, and only if something waits", async () => {
    const { s, r, tap } = setup();
    r.again();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.refreshes).toBe(0);
    s.up = false;
    const t = tap();
    await vi.advanceTimersByTimeAsync(700);
    await t;
    s.up = true;
    r.again();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.refreshes).toBe(1);
    r.again();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.refreshes).toBe(1);
  });
});
