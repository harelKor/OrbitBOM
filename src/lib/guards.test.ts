import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// Every server action checks the member's role itself (CLAUDE.md → Rules): anyone signed in can
// call an exported "use server" function straight from the browser, whatever the page shows.
// This reads the source and fails the deploy when an action names no role check (audit
// 2026-12-20 OPS-5 / Q12). A new helper that does the check for its callers goes in HELPERS,
// where its own body is checked too.

// getMember counts for reads any member may make: it's null for anyone not an approved member.
const CHECKS = ["requireMember", "getMember", "requireCapability", "requireAdmin", "checkCapability", "hasCapability", "requireMode"];
// Helpers in a "use server" file that run a role check for the actions calling them.
const HELPERS: Record<string, string> = {
  editMains: "src/app/(app)/robots/actions.ts",
  inserter: "src/app/onshape/panel/insert-actions.ts",
};

// Made for someone who isn't a member, so there is no role to check: it may only touch the request of
// whoever is signed in.
const NOT_A_MEMBER = [{ name: "askToJoin", path: "src/app/pending/actions.ts", check: /\bgetUser\(\)/ }];

const walk = (dir: string, out: string[] = []) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f)) out.push(p);
  }
  return out;
};
const isServerFile = (text: string) => /^["']use server["']/.test(text.trimStart());

// Each exported function (or exported const arrow) with the source up to the next one.
function actions(text: string) {
  const re = /export\s+(?:async\s+)?function\s+(\w+)\s*\(|export\s+const\s+(\w+)\s*=\s*async\b/g;
  const found: { name: string; at: number }[] = [];
  for (let m = re.exec(text); m; m = re.exec(text)) found.push({ name: m[1] ?? m[2], at: m.index });
  return found.map((f, i) => ({ name: f.name, body: text.slice(f.at, found[i + 1]?.at ?? text.length) }));
}

const files = walk("src").map((path) => ({ path, text: readFileSync(path, "utf8") })).filter((f) => isServerFile(f.text));
const guard = new RegExp(`\\b(?:${[...CHECKS, ...Object.keys(HELPERS)].join("|")})\\(`);

it("finds the server actions", () => {
  expect(files.length).toBeGreaterThan(20);
});

it("every server action checks a role", () => {
  const open = (path: string, a: { name: string; body: string }) => NOT_A_MEMBER.some((o) => o.name === a.name && o.path === path.replaceAll("\\", "/") && o.check.test(a.body));
  const unguarded = files.flatMap((f) => actions(f.text).filter((a) => !guard.test(a.body) && !open(f.path, a)).map((a) => `${f.path}: ${a.name}`));
  expect(unguarded).toEqual([]);
});

it("the helpers it trusts check a role themselves", () => {
  const core = new RegExp(`\\b(?:${CHECKS.join("|")})\\(`);
  for (const [name, path] of Object.entries(HELPERS)) {
    const text = readFileSync(path, "utf8");
    const at = text.search(new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`));
    expect(at, `${name} in ${path}`).toBeGreaterThanOrEqual(0);
    // Its body: up to the next top-level function.
    const rest = text.slice(at);
    const end = rest.slice(1).search(/\n(?:export\s+)?(?:async\s+)?function\s/);
    expect(core.test(end < 0 ? rest : rest.slice(0, end + 1)), `${name} names no role check`).toBe(true);
  }
});
