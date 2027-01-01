// Every test file gets a full day of Onshape calls, whatever the date. The real pacing gives early January about
// 32 a day, so from 1 January the database tests, which share one day's count, ran out and blocked the deploy
// (2027-01-01). A file about the pacing itself has `vi.unmock("@/config/onshapeBudget")`.
import { vi } from "vitest";

vi.mock("@/config/onshapeBudget", async (original) => {
  const real = await original<typeof import("@/config/onshapeBudget")>();
  return { ...real, pacedDailyCap: () => real.MOST_A_DAY };
});
