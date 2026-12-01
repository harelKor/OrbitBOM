/**
 * The clips the site may show, and the hand-made ones made ready for it.
 *
 *   npm run tutorials:manifest
 *
 * 1. Hand-made clips (scripts/tutorials/clips/<slug>/<n>.gif | webm | mp4 | mov | mkv, from the
 *    Claude in Chrome prompts or recorded inside Onshape) become the same MP4 (H.264, yuv420p,
 *    +faststart, no audio) + JPG poster as recordings, in scripts/tutorials/out/<slug>/<n>.mp4 | .jpg.
 *    A <n>.jpg / .png next to the clip is used as its poster, else its first frame. Converted
 *    again only when the source is newer.
 * 2. src/content/tutorials/videos.json lists every clip in out/ with its size and length
 *    ({ "<slug>/<n>": { "w": 1280, "h": 800, "s": 12.4 } }): a tutorial step shows its video only
 *    once it is listed there. Entries for clips that aren't in out/ are kept (they may be in R2
 *    from another PC); --prune drops them.
 *
 * The recorder and the upload script run both steps themselves.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ffmpegPath } from "./encode";
import { fail } from "./local";

const DIR = resolve("scripts/tutorials");
const OUT = join(DIR, "out");
const CLIPS = join(DIR, "clips");
export const VIDEOS_JSON = resolve("src/content/tutorials/videos.json");
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SOURCE = /^(\d{1,3})\.(gif|webm|mp4|mov|mkv)$/i;
// Hand-made clips are scaled down to fit this (a PC screen recording may be 2560 wide).
const MAX = { w: 1280, h: 1280 };

export type VideoInfo = { w: number; h: number; s: number };

// Size and length of a video, from ffmpeg's header dump (ffmpeg-static has no ffprobe).
export function probe(file: string): VideoInfo {
  const r = spawnSync(ffmpegPath(), ["-hide_banner", "-i", file], { encoding: "utf8" });
  const text = r.stderr ?? "";
  const d = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  const v = /Stream #[^\n]*Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b/.exec(text);
  if (!d || !v) fail(`Can't read ${file}: ${text.split("\n").slice(-3).join(" ")}`);
  return { w: Number(v[1]), h: Number(v[2]), s: Math.round((Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3])) * 10) / 10 };
}

function run(args: string[]) {
  const r = spawnSync(ffmpegPath(), ["-hide_banner", "-loglevel", "error", "-y", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) fail(`ffmpeg failed: ${r.stderr || r.error?.message}`);
}

// clips/<slug>/<n>.<ext> → out/<slug>/<n>.mp4 + .jpg. Returns the ids converted.
export function convertClips(): string[] {
  if (!existsSync(CLIPS)) return [];
  const done: string[] = [];
  for (const slug of readdirSync(CLIPS)) {
    const dir = join(CLIPS, slug);
    if (!SLUG.test(slug) || !statSync(dir).isDirectory()) continue;
    const names = readdirSync(dir);
    for (const name of names) {
      const m = SOURCE.exec(name);
      if (!m) continue;
      const n = String(Number(m[1]));
      const src = join(dir, name);
      const mp4 = join(OUT, slug, `${n}.mp4`);
      const jpg = join(OUT, slug, `${n}.jpg`);
      const poster = ["jpg", "jpeg", "png"].map((e) => join(dir, `${m[1]}.${e}`)).find(existsSync);
      const newest = Math.max(statSync(src).mtimeMs, poster ? statSync(poster).mtimeMs : 0);
      if (existsSync(mp4) && existsSync(jpg) && statSync(mp4).mtimeMs >= newest) continue;
      mkdirSync(dirname(mp4), { recursive: true });
      // Even sizes (yuv420p), no bigger than MAX, constant 30 fps (GIFs carry odd frame delays).
      const fit = `scale='min(${MAX.w},iw)':'min(${MAX.h},ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=30,format=yuv420p`;
      run(["-i", src, "-vf", fit, "-c:v", "libx264", "-preset", "slow", "-crf", "27", "-tune", "animation", "-g", "150", "-profile:v", "high", "-movflags", "+faststart", "-an", mp4]);
      const { w, h } = probe(mp4);
      if (poster) run(["-i", poster, "-vf", `scale=${w}:${h}`, "-frames:v", "1", "-q:v", "3", jpg]);
      else run(["-i", mp4, "-frames:v", "1", "-q:v", "3", jpg]);
      done.push(`${slug}/${n}`);
    }
  }
  return done;
}

// Every <slug>/<n>.mp4 in out/ (recorded or converted) into videos.json, merged with what's there.
export function writeVideosJson(opts: { prune?: boolean } = {}): { added: string[]; total: number } {
  let current: Record<string, VideoInfo> = {};
  try {
    current = JSON.parse(readFileSync(VIDEOS_JSON, "utf8"));
  } catch {
    // none yet
  }
  const found: Record<string, VideoInfo> = {};
  if (existsSync(OUT)) {
    for (const slug of readdirSync(OUT)) {
      const dir = join(OUT, slug);
      if (!SLUG.test(slug) || !statSync(dir).isDirectory()) continue;
      for (const name of readdirSync(dir)) {
        const m = /^(\d{1,3})\.mp4$/.exec(name);
        if (m && existsSync(join(dir, `${m[1]}.jpg`))) found[`${slug}/${m[1]}`] = probe(join(dir, name));
      }
    }
  }
  const added = Object.keys(found).filter((id) => JSON.stringify(current[id]) !== JSON.stringify(found[id]));
  const merged = { ...(opts.prune ? {} : current), ...found };
  const sorted = Object.fromEntries(Object.entries(merged).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })));
  mkdirSync(dirname(VIDEOS_JSON), { recursive: true });
  writeFileSync(VIDEOS_JSON, JSON.stringify(sorted, null, 2) + "\n");
  return { added, total: Object.keys(sorted).length };
}

// Both, with a line saying what changed.
export function refreshVideos(opts: { prune?: boolean } = {}) {
  const converted = convertClips();
  if (converted.length) console.log(`Converted hand-made clips: ${converted.join(", ")}`);
  const { added, total } = writeVideosJson(opts);
  console.log(`videos.json: ${total} clip(s)${added.length ? `, new or changed: ${added.join(", ")}` : ""}`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(DIR, "videos.ts")) refreshVideos({ prune: process.argv.includes("--prune") });
