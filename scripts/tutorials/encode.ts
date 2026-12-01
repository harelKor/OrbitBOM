// Turns a recorded clip (the page's frames + the recorder's timeline) into the MP4 and poster.
// Frames come only when the screen changed, each with its time, so they are laid out with their
// real durations (ffconcat), with the cut-out stretches (page loads) removed. The zoom is done
// here (zoompan) and the captions are laid over after it (PNG strips with a fade), so a zoom
// never crops them.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fail } from "./local";

export type Frame = { file: string; at: number }; // at: seconds (the browser's clock)
export type Cut = { from: number; to: number };
export type CaptionEvent = { at: number; png: string | null; height: number; top: boolean };
export type ZoomEvent = { at: number; scale: number; cx: number; cy: number; ms: number }; // cx / cy: CSS px

export type EncodeJob = {
  frames: Frame[];
  start: number;
  end: number;
  cuts: Cut[];
  captions: CaptionEvent[];
  zooms: ZoomEvent[];
  css: { w: number; h: number }; // the viewport, CSS px
  scale: number; // device pixels per CSS px in the frames
  out: { w: number; h: number }; // the video's size
  mp4: string;
  poster: string;
  posterAt?: number;
  workDir: string;
};

const FPS = 30;

export function ffmpegPath(): string {
  const env = process.env.FFMPEG_PATH;
  if (env && existsSync(env)) return env;
  try {
    const p = createRequire(resolve("package.json"))("ffmpeg-static") as string | null;
    if (p && existsSync(p)) return p;
  } catch {
    // not installed
  }
  if (spawnSync("ffmpeg", ["-hide_banner", "-version"]).status === 0) return "ffmpeg";
  fail("No ffmpeg with H.264. Run `npm run tutorials:setup` (installs ffmpeg-static, not saved to package.json), or set FFMPEG_PATH.");
}

// Real time (browser seconds) → video seconds, with the cuts taken out. A time inside a cut maps
// to where the cut starts, so the screen as it was when the cut ended shows right after it.
function timeMap(start: number, cuts: Cut[]) {
  const sorted = [...cuts].filter((c) => c.to > c.from).sort((a, b) => a.from - b.from);
  return (t: number) => {
    let v = Math.max(0, t - start);
    for (const c of sorted) {
      if (t <= c.from) break;
      v -= Math.min(t, c.to) - c.from;
    }
    return Math.max(0, v);
  };
}

const f = (n: number) => n.toFixed(4);

// A value over time as an ffmpeg expression of `it`: held, then eased (smoothstep) to each
// keyframe's value over its `d` seconds. Before keyframe k's move ends, its eased value applies
// (clamped to the previous value before the move starts); keyframes come in time order, each move
// ending before the next starts (the recorder waits out a zoom before going on).
export function piecewise(keys: { t: number; d: number; v: number }[]): string {
  let out = f(keys[keys.length - 1].v);
  for (let k = keys.length - 1; k >= 1; k--) {
    const { t, d, v } = keys[k];
    const prev = keys[k - 1].v;
    const p = `clip((it-${f(t)})/${f(Math.max(d, 0.001))},0,1)`;
    const eased = `(${f(prev)}+(${f(v - prev)})*${p}*${p}*(3-2*${p}))`;
    out = `if(lt(it,${f(t + d)}),${eased},${out})`;
  }
  return out;
}

export function encode(job: EncodeJob): { duration: number; size: number } {
  const ffmpeg = ffmpegPath();
  mkdirSync(job.workDir, { recursive: true });
  mkdirSync(dirname(job.mp4), { recursive: true });
  const v = timeMap(job.start, job.cuts);
  const duration = Math.max(0.5, v(job.end));

  // Frames at video times, on the output's frame grid; several landing on one slot (inside a cut,
  // or Chrome sending 60 a second) keep the last. Unsnapped, each of those got the 1/FPS minimum
  // duration, so the video ran later and later behind the timeline and `-t` cut its end off.
  const placed: { file: string; at: number }[] = [];
  for (const fr of [...job.frames].sort((a, b) => a.at - b.at)) {
    const at = Math.round(Math.min(v(fr.at), duration) * FPS) / FPS;
    if (placed.length && Math.abs(placed[placed.length - 1].at - at) < 1e-4) placed[placed.length - 1] = { file: fr.file, at };
    else placed.push({ file: fr.file, at });
  }
  if (!placed.length) fail("No frames were captured.");
  placed[0].at = 0;
  const lines = ["ffconcat version 1.0"];
  placed.forEach((p, i) => {
    const next = i + 1 < placed.length ? placed[i + 1].at : duration;
    lines.push(`file '${p.file.replace(/\\/g, "/")}'`, `duration ${f(Math.max(next - p.at, 1 / FPS))}`);
  });
  lines.push(`file '${placed[placed.length - 1].file.replace(/\\/g, "/")}'`);
  const list = join(job.workDir, "frames.ffconcat");
  writeFileSync(list, lines.join("\n"));

  // Video chain: constant frame rate, then zoom (or a plain downscale), then the captions.
  const { w: W, h: H } = job.out;
  const chain: string[] = [];
  const zooms = job.zooms.map((z) => ({ ...z, at: v(z.at) }));
  if (zooms.length) {
    const k0 = { t: 0, d: 0 };
    const zk = [{ ...k0, v: 1 }, ...zooms.map((z) => ({ t: z.at, d: z.ms / 1000, v: z.scale }))];
    const xk = [{ ...k0, v: job.css.w / 2 }, ...zooms.map((z) => ({ t: z.at, d: z.ms / 1000, v: z.cx }))];
    const yk = [{ ...k0, v: job.css.h / 2 }, ...zooms.map((z) => ({ t: z.at, d: z.ms / 1000, v: z.cy }))];
    // The frames' real pixels per CSS px (Chrome may send less than asked).
    const s = jpegWidth(placed[0].file) / job.css.w || job.scale;
    const x = `clip(${piecewise(xk)}*${f(s)}-iw/zoom/2,0,iw-iw/zoom)`;
    const y = `clip(${piecewise(yk)}*${f(s)}-ih/zoom/2,0,ih-ih/zoom)`;
    chain.push(`[0:v]fps=${FPS},zoompan=z='${piecewise(zk)}':x='${x}':y='${y}':d=1:s=${W}x${H}:fps=${FPS},setsar=1[v0]`);
  } else {
    chain.push(`[0:v]fps=${FPS},scale=${W}:${H}:flags=lanczos,setsar=1[v0]`);
  }
  const inputs = ["-f", "concat", "-safe", "0", "-i", list];
  const caps = captionSpans(job.captions.map((c) => ({ ...c, at: v(c.at) })), duration);
  caps.forEach((c, i) => {
    inputs.push("-loop", "1", "-framerate", String(FPS), "-t", f(duration), "-i", c.png);
    const fade = 0.2;
    const outAt = Math.max(c.from, c.to - fade);
    chain.push(`[${i + 1}:v]format=rgba,fade=t=in:st=${f(c.from)}:d=${fade}:alpha=1,fade=t=out:st=${f(outAt)}:d=${fade}:alpha=1[c${i}]`);
    const y = c.top ? Math.round(H * 0.035) : H - c.height - Math.round(H * 0.035);
    chain.push(`[v${i}][c${i}]overlay=x=0:y=${y}:enable='between(t,${f(c.from)},${f(c.to)})':eof_action=pass[v${i + 1}]`);
  });
  chain.push(`[v${caps.length}]format=yuv420p[out]`);
  const graph = join(job.workDir, "graph.txt");
  writeFileSync(graph, chain.join(";\n"));

  run(ffmpeg, [
    "-hide_banner", "-loglevel", "error", "-y",
    ...inputs,
    "-filter_complex_script", graph,
    "-map", "[out]",
    "-t", f(duration),
    "-c:v", "libx264", "-preset", "slow", "-crf", "27", "-tune", "animation", "-g", String(FPS * 5),
    "-pix_fmt", "yuv420p", "-profile:v", "high", "-movflags", "+faststart", "-an",
    job.mp4,
  ]);
  const at = Math.min(Math.max(job.posterAt ?? 0, 0), Math.max(0, duration - 0.1));
  run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-ss", f(at), "-i", job.mp4, "-frames:v", "1", "-q:v", "3", job.poster]);
  return { duration, size: statSync(job.mp4).size };
}

// Each caption from its time until the next caption (or the end); null hides it.
function captionSpans(events: CaptionEvent[], duration: number) {
  const spans: { png: string; from: number; to: number; height: number; top: boolean }[] = [];
  const sorted = [...events].sort((a, b) => a.at - b.at);
  sorted.forEach((e, i) => {
    if (!e.png) return;
    const to = i + 1 < sorted.length ? sorted[i + 1].at : duration;
    if (to - e.at > 0.05) spans.push({ png: e.png, from: e.at, to, height: e.height, top: e.top });
  });
  return spans;
}

// A JPEG's width, from its start-of-frame marker.
function jpegWidth(file: string): number {
  const b = readFileSync(file);
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) return 0;
    const marker = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return b.readUInt16BE(i + 7);
    i += 2 + len;
  }
  return 0;
}

function run(cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) fail(`ffmpeg failed (${r.status}):\n${r.stderr || r.error?.message}`);
}
