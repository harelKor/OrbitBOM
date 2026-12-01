/**
 * Tutorial video recorder (plan/tutorials.md → Videos).
 *
 *   npm run tutorials:record -- <slug> [<slug>…] | all   [--base http://localhost:3000] [--no-seed] [--headed] [--keep] [--only <n>]
 *
 * Drives the LOCAL site (`npm run dev` + the local Supabase, signed in with the Dev sign-in) with
 * Playwright's Chromium, one recording script per tutorial (scripts/tutorials/record/<slug>.ts,
 * API in api.ts). Each clip becomes scripts/tutorials/out/<slug>/<n>.mp4 (H.264, yuv420p,
 * +faststart, no audio) and <n>.jpg, listed in out/manifest.json and src/content/tutorials/videos.json
 * (the site shows a clip once it's there; in local dev it plays straight from out/). It seeds the demo data first
 * (seed.ts) unless --no-seed. --only 2 records just clip <slug>/2; --keep keeps the raw frames.
 * Scripts run one after another: they change the local data.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Browser, type BrowserContext, type CDPSession, type Locator } from "playwright-core";
import { Pool } from "pg";
import { DEMO_IDS, type Clip, type ClipAs, type Point, type Tape, type Target, type Viewport, type ZoomOptions } from "./api";
import { encode, type CaptionEvent, type Cut, type Frame, type ZoomEvent } from "./encode";
import { DEMO_ROBOT_ID, fail, localDatabaseUrl } from "./local";
import { overlayScript } from "./overlay";
import { refreshVideos } from "./videos";

const DIR = resolve("scripts/tutorials");
const OUT = join(DIR, "out");
const MANIFEST = join(OUT, "manifest.json");

// What each viewport records at: its CSS size and the video's size. Frames are CSS pixels: Chrome's
// screencast sends no more, and shooting 2× frames instead (for a sharper zoom) ran at ~4 frames a
// second on real pages (2026-12-01). So a zoom is an upscale, capped where text still reads well.
const VIEWPORTS: Record<Viewport, { css: { w: number; h: number }; out: { w: number; h: number }; maxZoom: number; touch: boolean }> = {
  pc: { css: { w: 1280, h: 800 }, out: { w: 1280, h: 800 }, maxZoom: 1.6, touch: false },
  phone: { css: { w: 390, h: 844 }, out: { w: 390, h: 844 }, maxZoom: 1.6, touch: true },
};
const PHONE_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36";
const CLIP_ID = /^([a-z0-9]+(?:-[a-z0-9]+)*)\/(\d{1,3})$/;

type Args = { slugs: string[]; base: string; seed: boolean; headed: boolean; keep: boolean; only: string | null };

function parseArgs(): Args {
  const a = process.argv.slice(2);
  const value = (flag: string) => {
    const i = a.indexOf(flag);
    return i >= 0 ? a[i + 1] : undefined;
  };
  const flags = new Set(["--base", "--only"]);
  const slugs = a.filter((x, i) => !x.startsWith("--") && !flags.has(a[i - 1] ?? ""));
  return {
    slugs,
    base: (value("--base") ?? process.env.TUTORIALS_BASE_URL ?? "http://localhost:3000").replace(/\/$/, ""),
    seed: !a.includes("--no-seed"),
    headed: a.includes("--headed"),
    keep: a.includes("--keep"),
    only: value("--only") ?? null,
  };
}

async function main() {
  const args = parseArgs();
  localDatabaseUrl();
  const base = new URL(args.base);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) fail(`--base ${args.base} isn't this machine: recordings only run against the local site.`);
  if (!args.slugs.length) fail("Name a recording script (scripts/tutorials/record/<slug>.ts) or `all`.");
  const available = readdirSync(join(DIR, "record")).filter((f) => f.endsWith(".ts")).map((f) => basename(f, ".ts")).sort();
  const slugs = args.slugs.includes("all") ? available : args.slugs;
  for (const s of slugs) if (!available.includes(s)) fail(`No recording script scripts/tutorials/record/${s}.ts (have: ${available.join(", ") || "none"}).`);

  // Load and check every script before recording anything.
  const jobs: { slug: string; clip: Clip }[] = [];
  const seen = new Set<string>();
  for (const slug of slugs) {
    const mod = (await import(pathToFileURL(join(DIR, "record", `${slug}.ts`)).href)) as { default?: Clip[] };
    const list = mod.default;
    if (!Array.isArray(list) || !list.length) fail(`record/${slug}.ts must default-export its clips (export default clips([...])).`);
    for (const clip of list) {
      const m = CLIP_ID.exec(clip.id);
      if (!m || m[1] !== slug) fail(`Clip id "${clip.id}" in record/${slug}.ts must be "${slug}/<n>".`);
      if (seen.has(clip.id)) fail(`Clip id "${clip.id}" is used twice.`);
      seen.add(clip.id);
      if (!VIEWPORTS[clip.viewport]) fail(`Clip ${clip.id}: viewport must be "pc" or "phone".`);
      if (args.only && m[2] !== args.only) continue;
      jobs.push({ slug, clip });
    }
  }
  if (!jobs.length) fail("No clips to record.");

  await checkServer(args.base);
  if (args.seed) seed();

  const browser = await launch(args.headed);
  const contexts = new Map<Viewport, BrowserContext>();
  const manifest = readManifest();
  const failed: string[] = [];
  try {
    for (const [i, { clip }] of jobs.entries()) {
      if (clip.reseed && i > 0) seed();
      let ctx = contexts.get(clip.viewport);
      if (!ctx) {
        ctx = await signedInContext(browser, args.base, clip.viewport);
        contexts.set(clip.viewport, ctx);
      }
      const started = Date.now();
      process.stdout.write(`● ${clip.id} (${clip.viewport}${clip.as && clip.as !== "admin" ? `, as ${clip.as}` : ""}) … `);
      await signInAs(clip.as ?? "admin");
      try {
        const result = await recordClip(browser, ctx, args, clip);
        manifest[clip.id] = result;
        writeManifest(manifest);
        console.log(`${result.duration.toFixed(1)} s, ${(result.size / 1024).toFixed(0)} KB (${((Date.now() - started) / 1000).toFixed(0)} s)`);
      } catch (e) {
        // A failed clip doesn't stop the run: the rest still record, and the list shows at the end.
        console.log(`FAILED`);
        console.error(`  ${(e as Error).message.split("\n").slice(0, 4).join("\n  ")}`);
        failed.push(clip.id);
      }
    }
  } finally {
    await browser.close();
    await signInAs("admin");
    await members.end();
  }
  if (failed.length) {
    console.error(`\n✖ ${failed.length} clip(s) failed: ${failed.join(", ")}`);
    process.exitCode = 1;
  }
  // The site shows a clip once it's in src/content/tutorials/videos.json.
  refreshVideos();
}

// The local dev account plays the clip's part: its member row is set to that role (see ClipAs).
const members = new Pool({ connectionString: localDatabaseUrl(), max: 1 });
const ROLES: Record<ClipAs, { isAdmin: boolean; team: "cad" | "build" | null; isMentor: boolean; name: string }> = {
  admin: { isAdmin: true, team: null, isMentor: false, name: "Demo Admin" },
  cad: { isAdmin: false, team: "cad", isMentor: false, name: "Demo CAD" },
  build: { isAdmin: false, team: "build", isMentor: false, name: "Demo Build" },
  mentor: { isAdmin: false, team: "cad", isMentor: true, name: "Demo Mentor" },
  none: { isAdmin: false, team: null, isMentor: false, name: "Demo Member" },
};
async function signInAs(as: ClipAs) {
  const email = process.env.DEV_LOGIN_EMAIL;
  if (!email) fail("DEV_LOGIN_EMAIL isn't set (.env.local).");
  const r = ROLES[as];
  if (!r) fail(`as: "${as}" isn't one of ${Object.keys(ROLES).join(", ")}.`);
  await members.query("UPDATE members SET is_admin = $1, team = $2, is_mentor = $3, name = $4 WHERE lower(email) = lower($5)", [r.isAdmin, r.team, r.isMentor, r.name, email]);
}

function seed() {
  const r = spawnSync(process.execPath, ["--import", "tsx", join(DIR, "seed.ts")], { stdio: "inherit" });
  if (r.status !== 0) fail("The demo seed failed.");
}

async function checkServer(base: string) {
  try {
    const res = await fetch(`${base}/login`, { redirect: "manual" });
    if (res.status >= 500) throw new Error(String(res.status));
  } catch (e) {
    fail(`The local site doesn't answer at ${base} (${(e as Error).message}). Start it with \`npm run dev\` (README "Local development").`);
  }
}

// Playwright's own Chromium (npx playwright-core install chromium), else any installed revision.
async function launch(headed: boolean): Promise<Browser> {
  try {
    return await chromium.launch({ headless: !headed });
  } catch (e) {
    const root = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), process.platform === "win32" ? "AppData/Local/ms-playwright" : process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright");
    const exe = (dir: string) =>
      process.platform === "win32" ? join(root, dir, "chrome-win64", "chrome.exe") : process.platform === "darwin" ? join(root, dir, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium") : join(root, dir, "chrome-linux", "chrome");
    const found = existsSync(root)
      ? readdirSync(root)
          .filter((d) => /^chromium-\d+$/.test(d))
          .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]))
          .map(exe)
          .find(existsSync)
      : undefined;
    if (!found) fail(`No Chromium for Playwright (${(e as Error).message.split("\n")[0]}). Run \`npx playwright-core install chromium\`.`);
    return chromium.launch({ headless: !headed, executablePath: found });
  }
}

async function signedInContext(browser: Browser, base: string, viewport: Viewport): Promise<BrowserContext> {
  const vp = VIEWPORTS[viewport];
  const ctx = await browser.newContext({
    viewport: { width: vp.css.w, height: vp.css.h },
    deviceScaleFactor: 1,
    isMobile: vp.touch,
    hasTouch: vp.touch,
    userAgent: vp.touch ? PHONE_UA : undefined,
    colorScheme: "light",
    reducedMotion: "no-preference",
    locale: "en-US",
    timezoneId: "Asia/Jerusalem",
  });
  const page = await ctx.newPage();
  await page.goto(`${base}/auth/dev?next=/`, { waitUntil: "load", timeout: 120_000 });
  const url = new URL(page.url());
  if (url.pathname.startsWith("/login") || url.pathname.startsWith("/pending"))
    fail(`The Dev sign-in didn't sign in (ended on ${url.pathname}). .env.local needs DEV_LOGIN=1, DEV_LOGIN_EMAIL / _PASSWORD, and that email in ADMIN_EMAILS.`);
  await page.close();
  await ctx.addCookies([{ name: "orbit-robot", value: DEMO_ROBOT_ID, url: base }]);
  return ctx;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now() / 1000;
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

async function recordClip(browser: Browser, ctx: BrowserContext, args: Args, clip: Clip) {
  const vp = VIEWPORTS[clip.viewport];
  const [, slug, n] = CLIP_ID.exec(clip.id)!;
  const work = join(tmpdir(), "orbit-tutorials", `${slug}-${n}-${Date.now()}`);
  mkdirSync(join(work, "frames"), { recursive: true });
  await ctx.addCookies([{ name: "orbit-mode", value: clip.mode ?? "edit", url: args.base }]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  // tsx keeps function names with a __name() helper the page doesn't have.
  await page.addInitScript({ content: `var __name = (f) => f; (${overlayScript.toString()})(${JSON.stringify(clip.viewport)});` });

  // Warm the pages (dev compiles each on its first visit), then open the start page.
  for (const path of [...(clip.warm ?? []), clip.start ?? "/"]) {
    await page.goto(args.base + path, { waitUntil: "load", timeout: 180_000 });
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  }
  await sleep(700);
  if (clip.prepare) {
    await clip.prepare({ page, ids: DEMO_IDS });
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
    await sleep(500);
  }

  // Frames: Chrome's screencast pushes a frame whenever the screen changes, with its time.
  const frames: Frame[] = [];
  const writes: Promise<void>[] = [];
  const cdp: CDPSession = await ctx.newCDPSession(page);
  cdp.on("Page.screencastFrame", (ev) => {
    const file = join(work, "frames", `${String(frames.length).padStart(6, "0")}.jpg`);
    frames.push({ file, at: ev.metadata.timestamp ?? now() });
    writes.push(Promise.resolve().then(() => writeFileSync(file, Buffer.from(ev.data, "base64"))));
    cdp.send("Page.screencastFrameAck", { sessionId: ev.sessionId }).catch(() => {});
  });

  const cuts: Cut[] = [];
  const captions: CaptionEvent[] = [];
  const zooms: ZoomEvent[] = [];
  const captionAt = clip.captionAt ?? "bottom";
  const pos = { x: vp.css.w * 0.62, y: vp.css.h * 0.55 };
  let zoom = { scale: 1, cx: vp.css.w / 2, cy: vp.css.h / 2 };
  const captioner = await captionMaker(browser, vp.out.w, clip.viewport, work);

  if (vp.touch) await page.evaluate(`window.__tut && window.__tut.place(${pos.x}, ${pos.y})`);
  else await page.mouse.move(pos.x, pos.y);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });
  await sleep(400);

  const isPoint = (target: Target | Point): target is Point => typeof target === "object" && target !== null && "x" in target && typeof (target as Point).x === "number";
  const locate = (target: Target): Locator => (typeof target === "string" ? page.locator(target).first() : target);
  const offCamera = async <T>(fn: () => Promise<T>): Promise<T> => {
    const from = now();
    try {
      return await fn();
    } finally {
      cuts.push({ from, to: now() });
    }
  };
  // Waits that run long (a page compiling, a slow answer) are cut, all but the first 0.4 s.
  const patient = async <T>(fn: () => Promise<T>): Promise<T> => {
    const from = now();
    const r = await fn();
    if (now() - from > 1) cuts.push({ from: from + 0.4, to: now() });
    return r;
  };
  // The element to act on: of a selector's matches, the first one across the screen (the closed
  // side panels sit off-canvas, so their copy of a link counts as "visible" yet can't be tapped).
  const onScreen = async (target: Target): Promise<Locator> => {
    const all = typeof target === "string" ? page.locator(target) : target;
    await patient(() => all.first().waitFor({ state: "visible" }));
    const n = await all.count();
    for (let i = 0; i < n; i++) {
      const box = await all.nth(i).boundingBox();
      if (box && box.width > 0 && box.x + box.width > 1 && box.x < vp.css.w - 1) return all.nth(i);
    }
    return all.first();
  };
  // Headless Chrome may draw a heavy change (a window over a blurred page) seconds after the DOM
  // has it, so before acting, wait for a frame drawn after an invisible nudge: the video then shows
  // what the recorder sees. A long wait is cut out.
  const synced = async () => {
    const from = now();
    await page.evaluate("window.__tut && window.__tut.tick()").catch(() => {});
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline && !(frames.length && frames[frames.length - 1].at > from)) await sleep(25);
    if (now() - from > 0.3) cuts.push({ from: from + 0.15, to: now() });
  };
  const pointOf = async (target: Target | Point) => {
    if (isPoint(target)) {
      await synced();
      return { x: target.x, y: target.y, box: { x: target.x - 20, y: target.y - 20, width: 40, height: 40 } };
    }
    const loc = await onScreen(target);
    await loc.scrollIntoViewIfNeeded();
    // Wait out windows fading or sliding in (finite CSS animations / transitions, at most 1.5 s)…
    await page
      .evaluate(`Promise.race([new Promise((r) => setTimeout(r, 1500)), Promise.all(document.getAnimations().filter((a) => a.playState === "running" && a.effect && a.effect.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})))])`)
      .catch(() => {});
    // …and a smooth scroll: the box must hold still for 2 reads.
    let box = await loc.boundingBox();
    for (let i = 0, still = 0; i < 25 && still < 2; i++) {
      await sleep(70);
      const next = await loc.boundingBox();
      still = box && next && Math.abs(next.x - box.x) < 0.5 && Math.abs(next.y - box.y) < 0.5 && Math.abs(next.width - box.width) < 0.5 ? still + 1 : 0;
      box = next;
    }
    if (!box) throw new Error(`${String(target)} has no box on screen`);
    await synced();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
  };
  const visible = (x: number, y: number) => {
    const hw = vp.css.w / zoom.scale / 2;
    const hh = vp.css.h / zoom.scale / 2;
    const cx = Math.min(Math.max(zoom.cx, hw), vp.css.w - hw);
    const cy = Math.min(Math.max(zoom.cy, hh), vp.css.h - hh);
    // A few px of margin, not a share of the view: a share ruled out everything along the screen's
    // edge (the top bar), so a zoom on it undid itself at the first glide.
    return Math.abs(x - cx) < hw - 10 && Math.abs(y - cy) < hh - 10;
  };
  const glide = async (x: number, y: number) => {
    if (zoom.scale > 1 && !visible(x, y)) await tape.unzoom();
    const dist = Math.hypot(x - pos.x, y - pos.y);
    const ms = Math.min(1000, Math.max(350, 260 + dist * 0.9));
    if (vp.touch) {
      await page.evaluate(`window.__tut && window.__tut.glide(${x}, ${y}, ${ms})`);
    } else {
      const from = { ...pos };
      const t0 = Date.now();
      for (;;) {
        const k = Math.min(1, (Date.now() - t0) / ms);
        const e = ease(k);
        await page.mouse.move(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
        if (k >= 1) break;
        await sleep(12);
      }
    }
    pos.x = x;
    pos.y = y;
  };
  // Fingers moving from → to together over `ms` (after holding still `hold` ms), through CDP so the
  // page gets real touch events (the finger dot follows them).
  const touchPath = async (fingers: [{ x: number; y: number }, { x: number; y: number }][], ms: number, hold: number) => {
    const at = (k: number) => fingers.map(([a, b], id) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, id, radiusX: 6, radiusY: 6, force: 1 }));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
    if (hold) await sleep(hold);
    const t0 = Date.now();
    for (;;) {
      const k = Math.min(1, (Date.now() - t0) / Math.max(ms, 1));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(ease(k)) });
      if (k >= 1) break;
      await sleep(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const restore = async () => {
    // A full page load drops the overlay; put the cursor back where it was.
    if (vp.touch) await page.evaluate(`window.__tut && (window.__tut.place(${pos.x}, ${pos.y}), window.__tut.show(false))`).catch(() => {});
    else await page.mouse.move(pos.x, pos.y);
  };

  const tape: Tape = {
    page,
    viewport: clip.viewport,
    ids: DEMO_IDS,
    async goto(path) {
      await offCamera(async () => {
        await page.goto(args.base + path, { waitUntil: "load", timeout: 180_000 });
        await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
        await restore();
        await sleep(400);
      });
    },
    async click(target, caption) {
      if (caption !== undefined) await tape.caption(caption);
      const p = await pointOf(target);
      await glide(p.x, p.y);
      await sleep(140);
      if (vp.touch) await page.touchscreen.tap(p.x, p.y);
      else {
        await page.mouse.down();
        await sleep(70);
        await page.mouse.up();
      }
      await sleep(350);
    },
    async type(target, text, caption, opts) {
      await tape.click(target, caption);
      if (opts?.replace) {
        await page.keyboard.press("Control+A");
        await page.keyboard.press("Backspace");
      }
      for (const ch of text) {
        await page.keyboard.type(ch);
        await sleep(45 + Math.random() * 70 + (ch === " " ? 60 : 0));
      }
      await sleep(300);
    },
    async press(key, caption) {
      if (caption !== undefined) await tape.caption(caption);
      await synced();
      await page.keyboard.press(key);
      await sleep(350);
    },
    async rightClick(target, caption) {
      if (caption !== undefined) await tape.caption(caption);
      const p = await pointOf(target);
      await glide(p.x, p.y);
      await sleep(140);
      await page.mouse.click(p.x, p.y, { button: "right", delay: 70 });
      await sleep(400);
    },
    async doubleClick(target, caption) {
      if (caption !== undefined) await tape.caption(caption);
      const p = await pointOf(target);
      await glide(p.x, p.y);
      await sleep(140);
      if (vp.touch) {
        await page.touchscreen.tap(p.x, p.y);
        await sleep(90);
        await page.touchscreen.tap(p.x, p.y);
      } else await page.mouse.dblclick(p.x, p.y, { delay: 60 });
      await sleep(400);
    },
    async drag(from, to, opts) {
      if (opts?.caption !== undefined) await tape.caption(opts.caption);
      const a = await pointOf(from);
      const b = typeof to === "object" && to !== null && "dx" in to ? { x: a.x + (to.dx ?? 0), y: a.y + (to.dy ?? 0) } : await pointOf(to as Target | Point);
      await glide(a.x, a.y);
      await sleep(150);
      const ms = opts?.ms ?? Math.min(1600, Math.max(500, Math.hypot(b.x - a.x, b.y - a.y) * 2.2));
      if (vp.touch) {
        await touchPath([[a, b]], ms, opts?.hold ?? 0);
      } else {
        const button = opts?.button ?? "left";
        await page.mouse.down({ button });
        await sleep(opts?.hold ?? 120);
        const t0 = Date.now();
        for (;;) {
          const k = Math.min(1, (Date.now() - t0) / ms);
          const e = ease(k);
          await page.mouse.move(a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e);
          if (k >= 1) break;
          await sleep(14);
        }
        await sleep(120);
        await page.mouse.up({ button });
      }
      pos.x = b.x;
      pos.y = b.y;
      await sleep(350);
    },
    async wheel(target, deltaY, opts) {
      if (opts?.caption !== undefined) await tape.caption(opts.caption);
      const p = await pointOf(target);
      await glide(p.x, p.y);
      const steps = Math.max(1, Math.round(Math.abs(deltaY) / 60));
      for (let i = 0; i < steps; i++) {
        await page.mouse.wheel(0, Math.sign(deltaY) * 60);
        await sleep(opts?.stepMs ?? 45);
      }
      await sleep(400);
    },
    async scrollBy(deltaY, target) {
      if (target) await locate(target).evaluate((el, dy) => el.scrollBy({ top: dy, behavior: "smooth" }), deltaY);
      else await page.evaluate((dy) => window.scrollBy({ top: dy, behavior: "smooth" }), deltaY);
      await sleep(Math.min(1500, 450 + Math.abs(deltaY) * 0.8));
    },
    async longPress(target, opts) {
      if (opts?.caption !== undefined) await tape.caption(opts.caption);
      const p = await pointOf(target);
      await glide(p.x, p.y);
      await sleep(120);
      const ms = opts?.ms ?? 800;
      if (vp.touch) await touchPath([[p, p]], 30, ms);
      else {
        await page.mouse.down();
        await sleep(ms);
        await page.mouse.up();
      }
      await sleep(350);
    },
    async swipe(target, by, opts) {
      if (opts?.caption !== undefined) await tape.caption(opts.caption);
      const a = await pointOf(target);
      const b = { x: a.x + (by.dx ?? 0), y: a.y + (by.dy ?? 0) };
      await glide(a.x, a.y);
      await sleep(120);
      const ms = opts?.ms ?? 450;
      if (vp.touch) await touchPath([[a, b]], ms, 0);
      else {
        await page.mouse.down();
        for (let i = 1; i <= 20; i++) {
          await page.mouse.move(a.x + ((b.x - a.x) * i) / 20, a.y + ((b.y - a.y) * i) / 20);
          await sleep(ms / 20);
        }
        await page.mouse.up();
      }
      pos.x = b.x;
      pos.y = b.y;
      await sleep(400);
    },
    async pinch(target, scale, opts) {
      if (opts?.caption !== undefined) await tape.caption(opts.caption);
      const c = await pointOf(target);
      await glide(c.x, c.y);
      const r0 = 40;
      const r1 = r0 * scale;
      await touchPath(
        [
          [{ x: c.x - r0, y: c.y }, { x: c.x - r1, y: c.y }],
          [{ x: c.x + r0, y: c.y }, { x: c.x + r1, y: c.y }],
        ],
        opts?.ms ?? 700,
        0,
      );
      await sleep(400);
    },

    async hover(target, caption) {
      if (caption !== undefined) await tape.caption(caption);
      const p = await pointOf(target);
      await glide(p.x, p.y);
      await sleep(500);
    },
    async select(target, value, caption) {
      if (caption !== undefined) await tape.caption(caption);
      const p = await pointOf(target);
      await glide(p.x, p.y);
      await sleep(150);
      await (await onScreen(target)).selectOption(value);
      await sleep(400);
    },
    async scrollTo(target) {
      const loc = locate(target);
      await patient(() => loc.waitFor({ state: "attached" }));
      await loc.evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }));
      await sleep(800);
    },
    async caption(text) {
      if (!text) {
        captions.push({ at: now(), png: null, height: 0, top: captionAt === "top" });
        return;
      }
      const c = await captioner(text);
      captions.push({ at: now(), png: c.png, height: c.height, top: captionAt === "top" });
    },
    async zoom(target, opts?: ZoomOptions) {
      const p = await pointOf(target);
      const fit = Math.min(vp.css.w / (p.box.width * 1.35), vp.css.h / (p.box.height * 1.35));
      const scale = Math.min(vp.maxZoom, Math.max(1.15, opts?.scale ?? fit));
      const ms = opts?.ms ?? 700;
      const hw = vp.css.w / scale / 2;
      const hh = vp.css.h / scale / 2;
      zoom = { scale, cx: Math.min(Math.max(p.x, hw), vp.css.w - hw), cy: Math.min(Math.max(p.y, hh), vp.css.h - hh) };
      zooms.push({ at: now(), ms, ...zoom });
      await sleep(ms + 100);
    },
    async unzoom(opts) {
      if (zoom.scale === 1) return;
      const ms = opts?.ms ?? 600;
      zoom = { scale: 1, cx: vp.css.w / 2, cy: vp.css.h / 2 };
      zooms.push({ at: now(), ms, ...zoom });
      await sleep(ms + 100);
    },
    wait: async (ms) => {
      await sleep(ms);
    },
    async waitFor(target, opts) {
      await patient(() => locate(target).waitFor({ state: "visible", timeout: opts?.timeout }));
      // The screencast can trail the DOM by a second on a heavy page: what follows (a caption) must
      // not land on frames still showing the page before.
      await synced();
    },
    offCamera,
  };

  const start = now();
  try {
    await clip.run(tape);
    await sleep(900);
  } catch (e) {
    await page.screenshot({ path: join(OUT, `failed-${slug}-${n}.png`) }).catch(() => {});
    await cdp.send("Page.stopScreencast").catch(() => {});
    await page.close();
    throw new Error(`Clip ${clip.id} failed (screenshot: out/failed-${slug}-${n}.png): ${(e as Error).message}`);
  }
  const end = now();
  await cdp.send("Page.stopScreencast");
  await Promise.all(writes);
  await page.close();

  // The video starts at the first frame (the loaded page), never on a blank screen.
  const first = frames.length ? Math.min(...frames.map((f) => f.at)) : start;
  if (process.env.TUTORIALS_DEBUG) {
    const r = (x: number) => (x - first).toFixed(2);
    console.log(`
  cuts ${cuts.map((c) => `${r(c.from)}–${r(c.to)}`).join(" ")}
  zooms ${zooms.map((z) => `${r(z.at)}×${z.scale.toFixed(2)}`).join(" ")}
  captions ${captions.map((c) => r(c.at)).join(" ")}
  frames ${frames.map((f) => r(f.at)).join(" ")}`);
  }
  const mp4 = join(OUT, slug, `${n}.mp4`);
  const poster = join(OUT, slug, `${n}.jpg`);
  const { duration, size } = encode({
    frames,
    start: first,
    end,
    cuts,
    captions,
    zooms,
    css: vp.css,
    scale: 1,
    out: vp.out,
    mp4,
    poster,
    posterAt: clip.poster,
    workDir: work,
  });
  if (!args.keep) rmSync(work, { recursive: true, force: true });
  else console.log(`\n  frames kept in ${work}`);
  return { id: clip.id, file: `${slug}/${n}.mp4`, poster: `${slug}/${n}.jpg`, viewport: clip.viewport, width: vp.out.w, height: vp.out.h, duration: Math.round(duration * 10) / 10, size, recordedAt: new Date().toISOString() };
}

// Caption strips as transparent PNGs the width of the video, drawn by the browser (so they use a
// real font) and laid over the video by the encoder.
async function captionMaker(browser: Browser, width: number, viewport: Viewport, work: string) {
  const page = await browser.newPage({ viewport: { width, height: 400 }, deviceScaleFactor: 1 });
  const cache = new Map<string, { png: string; height: number }>();
  const size = viewport === "phone" ? 15 : 22;
  return async (text: string) => {
    const hit = cache.get(text);
    if (hit) return hit;
    await page.setContent(
      `<html><body style="margin:0;background:transparent">
        <div id="strip" style="display:flex;justify-content:center;padding:6px 16px;">
          <div style="max-width:${Math.round(width * 0.86)}px;padding:${Math.round(size * 0.55)}px ${Math.round(size * 0.9)}px;border-radius:${Math.round(size * 0.8)}px;
                      background:rgba(15,23,42,.86);color:#fff;font:600 ${size}px/1.3 'Segoe UI',system-ui,-apple-system,sans-serif;text-align:center;
                      box-shadow:0 4px 18px rgba(0,0,0,.28);letter-spacing:.01em" dir="auto">${escapeHtml(text)}</div>
        </div></body></html>`,
    );
    const strip = page.locator("#strip");
    const box = await strip.boundingBox();
    const png = join(work, `caption-${cache.size}.png`);
    await strip.screenshot({ path: png, omitBackground: true });
    const made = { png, height: Math.round(box?.height ?? 60) };
    cache.set(text, made);
    return made;
  };
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

type ManifestEntry = Awaited<ReturnType<typeof recordClip>>;
function readManifest(): Record<string, ManifestEntry> {
  try {
    return JSON.parse(readFileSync(MANIFEST, "utf8"));
  } catch {
    return {};
  }
}
function writeManifest(m: Record<string, ManifestEntry>) {
  mkdirSync(OUT, { recursive: true });
  const sorted = Object.fromEntries(Object.entries(m).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })));
  writeFileSync(MANIFEST, JSON.stringify(sorted, null, 2) + "\n");
}

main().catch((e) => {
  console.error(`\n✖ ${(e as Error).message ?? e}`);
  process.exit(1);
});
