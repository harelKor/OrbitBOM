import { beforeEach, describe, expect, it, vi } from "vitest";

// What the monitor says about the database backups, by what is in R2 and whether the hourly timer is on.
const state = vi.hoisted(() => ({ files: {} as Record<string, number>, sizes: {} as Record<string, number>, hourlyOn: false, drillOn: false, drill: null as string | null, drillOnSince: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ db: { execute: async () => ({ rows: [{ bytes: "1", applied: 0, missing: [], ahead: 0 }] }) } }));
vi.mock("./appErrors", () => ({ ERROR_ALERT_COUNT: 5, errorsLastHour: async () => 0 }));
vi.mock("node:fs", async (real) => ({ ...(await real<typeof import("node:fs")>()), existsSync: (path: string) => (path.includes("drill") ? state.drillOn : state.hourlyOn) }));
vi.mock("node:fs/promises", async (real) => ({
  ...(await real<typeof import("node:fs/promises")>()),
  readFile: async () => {
    if (state.drill === null) throw new Error("ENOENT");
    return state.drill;
  },
  lstat: async () => ({ mtime: new Date(Date.now() - state.drillOnSince * 3_600_000) }),
}));
vi.mock("@/lib/storage/r2", () => ({
  storageConfigured: () => true,
  listObjects: async (prefix: string) =>
    Object.entries(state.files)
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, hours]) => ({ key, bytes: state.sizes[key] ?? 1, modified: new Date(Date.now() - hours * 3_600_000) })),
}));

const { statusChecks } = await import("./status");
const checks = async () => (await statusChecks()).checks;

beforeEach(() => {
  state.hourlyOn = false;
  state.drillOn = false;
  state.drill = null;
  state.drillOnSince = 0;
  state.sizes = {};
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

describe("the monitor's backup sizes", () => {
  it("fails a nightly dump far smaller than the one before, not the auth rows beside it", async () => {
    state.files["backups/sql/daily/2027-01-08.sql.gz"] = 38;
    state.files["backups/sql/daily/2027-01-09-auth.sql.gz"] = 14;
    state.sizes = { "backups/sql/daily/2027-01-08.sql.gz": 3_000_000, "backups/sql/daily/2027-01-09.sql.gz": 2_900_000, "backups/sql/daily/2027-01-09-auth.sql.gz": 20_000 };
    expect((await checks()).sqlBackup.ok).toBe(true);
    state.sizes["backups/sql/daily/2027-01-09.sql.gz"] = 1_000_000;
    expect((await checks()).sqlBackup).toMatchObject({ ok: false, detail: expect.stringContaining("1 MB against 2.9 MB") });
  });

  it("compares the hourly ones too while their timer is on", async () => {
    state.hourlyOn = true;
    state.files["backups/sql/hourly/2027-01-10T1500.sql.gz"] = 1.5;
    state.files["backups/sql/hourly/2027-01-10T1600.sql.gz"] = 0.5;
    state.sizes = { "backups/sql/hourly/2027-01-10T1500.sql.gz": 3_000_000, "backups/sql/hourly/2027-01-10T1600.sql.gz": 100_000 };
    expect((await checks()).hourlyBackup.ok).toBe(false);
  });
});

describe("the monitor's restore drill", () => {
  it("is watched only while its timer is on", async () => {
    expect((await checks()).restoreDrill).toBeUndefined();
  });

  it("waits for the first Sunday after the timer was turned on", async () => {
    state.drillOn = true;
    state.drillOnSince = 30;
    expect((await checks()).restoreDrill.ok).toBe(true);
    state.drillOnSince = 24 * 10;
    expect((await checks()).restoreDrill.ok).toBe(false);
  });

  it("reads the last drill's result and its age", async () => {
    state.drillOn = true;
    state.drill = JSON.stringify({ at: new Date(Date.now() - 50 * 3_600_000).toISOString(), ok: true, detail: "daily/2027-01-09.sql.gz: 78 tables" });
    expect((await checks()).restoreDrill).toMatchObject({ ok: true, detail: expect.stringContaining("78 tables") });
    state.drill = JSON.stringify({ at: new Date().toISOString(), ok: false, detail: "could not load" });
    expect((await checks()).restoreDrill.ok).toBe(false);
    state.drill = JSON.stringify({ at: new Date(Date.now() - 24 * 9 * 3_600_000).toISOString(), ok: true, detail: "" });
    expect((await checks()).restoreDrill.ok).toBe(false);
  });
});
