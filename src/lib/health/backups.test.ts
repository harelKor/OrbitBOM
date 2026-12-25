import { beforeEach, describe, expect, it, vi } from "vitest";

// What the monitor says about the database backups, by what is in R2 and whether the hourly timer is on.
const state = vi.hoisted(() => ({ files: {} as Record<string, number>, hourlyOn: false }));
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ db: { execute: async () => ({ rows: [{ bytes: "1", applied: 0, missing: [], ahead: 0 }] }) } }));
vi.mock("./appErrors", () => ({ ERROR_ALERT_COUNT: 5, errorsLastHour: async () => 0 }));
vi.mock("node:fs", async (real) => ({ ...(await real<typeof import("node:fs")>()), existsSync: () => state.hourlyOn }));
vi.mock("@/lib/storage/r2", () => ({
  storageConfigured: () => true,
  listObjects: async (prefix: string) =>
    Object.entries(state.files)
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, hours]) => ({ key, bytes: 1, modified: new Date(Date.now() - hours * 3_600_000) })),
}));

const { statusChecks } = await import("./status");
const checks = async () => (await statusChecks()).checks;

beforeEach(() => {
  state.hourlyOn = false;
  state.files = { "backups/sql/daily/2027-01-09.sql.gz": 14, "backups/orbitparts-2027-01-09.json.gz": 10 };
});

describe("the monitor's backup checks", () => {
  it("are fine with last night's copies", async () => {
    const c = await checks();
    expect([c.sqlBackup.ok, c.jsonBackup.ok, "hourlyBackup" in c]).toEqual([true, true, false]);
  });

  it("notice a nightly backup that stopped, whatever other copies are newer", async () => {
    state.files["backups/sql/daily/2027-01-09.sql.gz"] = 30;
    state.files["backups/sql/hourly/2027-01-10T1500.sql.gz"] = 0.5;
    state.files["backups/sql/before/2027-01-10T150000-abc.sql.gz"] = 0.2;
    expect((await checks()).sqlBackup.ok).toBe(false);
  });

  it("watch the hourly ones only while their timer is on", async () => {
    state.files["backups/sql/hourly/2027-01-10T1500.sql.gz"] = 4;
    expect((await checks()).hourlyBackup).toBeUndefined();
    state.hourlyOn = true;
    expect((await checks()).hourlyBackup).toMatchObject({ ok: false, detail: "newest 4 h old" });
    state.files["backups/sql/hourly/2027-01-10T1800.sql.gz"] = 0.9;
    expect((await checks()).hourlyBackup.ok).toBe(true);
  });
});
