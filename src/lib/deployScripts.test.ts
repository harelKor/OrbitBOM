// Pieces of the server scripts in deploy/, run in bash with systemctl, curl and sudo faked.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const BASH = process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "/bin/bash";
const script = (name: string) => readFileSync(`deploy/${name}`, "utf8").replace(/\r\n/g, "\n");
const fn = (name: string, f: string) => script(name).match(new RegExp(`^${f}\\(\\) \\{[^\\n]*\\n[\\s\\S]*?^\\}`, "m"))![0];
const bash = (code: string, env: Record<string, string> = {}) => spawnSync(BASH, ["-c", `set -euo pipefail\n${code}`], { encoding: "utf8", env: { ...process.env, ...env } });

describe.skipIf(!existsSync(BASH))("server scripts", () => {
  it("reads a pasted passphrase without the paste's markers", () => {
    const clean = (typed: string) => bash(`${fn("env-copy.sh", "clean")}\nclean "$TYPED"`, { TYPED: typed }).stdout;
    expect(clean("\x1b[200~correct horse\x1b[201~")).toBe("correct horse");
    expect(clean("  typed by hand \r")).toBe("typed by hand");
    expect(clean("a[200~b $x `y`")).toBe("a[200~b $x `y`");
  });

  // $1..: "show -p <property> --value <job>" answers from STATE_<job>; stop and start are written down.
  const systemctl = `systemctl() {
  case "$1" in
    show) local state=inactive:dead; case "$5" in *"$JOB".service) state="$STATE" ;; esac
      if [ "$3" = ActiveState ]; then echo "\${state%%:*}"; else echo "\${state#*:}"; fi ;;
    *) echo "$*" ;;
  esac
}`;
  const idle = (state: string) =>
    bash(`${systemctl}\nTMP="$(mktemp -d)"; APP=""; RETRY=()\n${fn("move-db.sh", "cleanup")}\n${fn("move-db.sh", "idle_jobs")}\ntrap cleanup EXIT\nidle_jobs\necho moved`, { JOB: "orbitparts-keep-alive", STATE: state });

  it("puts off a job that only waits to try again, and starts it at the end", () => {
    const r = idle("activating:auto-restart");
    expect(r.status).toBe(0);
    const said = r.stdout.trim().split("\n");
    expect(said[0]).toBe("stop orbitparts-keep-alive.service");
    expect(said[1]).toBe("moved");
    expect(said).toContain("start --no-block orbitparts-keep-alive.service");
  });

  it("waits for a job at work, and leaves idle ones alone", () => {
    const busy = idle("activating:start");
    expect(busy.status).not.toBe(0);
    expect(busy.stderr).toContain("orbitparts-keep-alive is running");
    const none = idle("inactive:dead");
    expect([none.status, none.stdout.trim()]).toEqual([0, "moved"]);
  });

  // Links and mv -T need a real Linux file system.
  it.skipIf(process.platform === "win32")("keeps the uploaded bundle until the new release answers", () => {
    const root = mkdtempSync(path.join(tmpdir(), "release-"));
    try {
      for (const d of ["incoming", "releases", "bin", "app"]) mkdirSync(`${root}/${d}`);
      writeFileSync(`${root}/app/server.js`, "");
      execFileSync("tar", ["-czf", `${root}/incoming/abc.tar.gz`, "-C", `${root}/app`, "."]);
      for (const [name, body] of [["sudo", "exit 0"], ["sleep", "exit 0"], ["curl", `test -f ${root}/up`]]) writeFileSync(`${root}/bin/${name}`, `#!/bin/bash\n${body}\n`, { mode: 0o755 });
      writeFileSync(`${root}/release.sh`, script("release.sh").replace("ROOT=/opt/orbitparts", `ROOT=${root}`));
      const release = () => spawnSync(BASH, [`${root}/release.sh`, "abc"], { encoding: "utf8", env: { ...process.env, PATH: `${root}/bin:${process.env.PATH}` } });
      expect(release().status).not.toBe(0);
      expect(readdirSync(`${root}/incoming`)).toEqual(["abc.tar.gz"]);
      // "Re-run failed jobs": the same bundle, now working.
      writeFileSync(`${root}/up`, "");
      const again = release();
      expect(again.stderr).toBe("");
      expect(again.status).toBe(0);
      expect(readdirSync(`${root}/incoming`)).toEqual([]);
      expect(release().stderr).toContain("Re-run all jobs");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
