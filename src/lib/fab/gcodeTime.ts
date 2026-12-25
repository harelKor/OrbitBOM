// How long a CNC program cuts, read from its G-code: each move's length ÷ its feed. The machine's
// own time is longer (it slows into corners, changes tools, is loaded by hand), so this is a floor
// that past batches correct, not an answer. Pure; plan/fab-time-estimates.md.

export type GcodeTime = {
  cutMinutes: number; // moves at a feed
  cutM: number; // metres cut
  rapidM: number; // metres of rapid moves (their speed is the machine's, not in the file)
  dwellMinutes: number;
  toolChanges: number;
  tools: string[]; // as the program names them
  feeds: { feed: number; minutes: number }[]; // mm/min, the most used first
  deepestMm: number | null; // lowest Z
  unread: string[]; // what it holds that this doesn't time
};

const TAU = Math.PI * 2;

export function gcodeTime(text: string): GcodeTime | null {
  let [x, y, z] = [0, 0, 0];
  let unit = 1; // mm per program unit
  let relative = false;
  let motion = -1;
  let plane = 17;
  let feed = 0; // mm/min
  let returnToR = false;
  let holeZ: number | null = null;
  let holeR: number | null = null;
  let [cutMinutes, cutMm, rapidMm, dwell, toolChanges, moves] = [0, 0, 0, 0, 0, 0];
  let deepest: number | null = null;
  let picked: string | null = null;
  let loaded: string | null = null;
  const tools = new Set<string>();
  const byFeed = new Map<number, number>();
  const unread = new Set<string>();

  const cut = (mm: number) => {
    if (!mm) return;
    cutMm += mm;
    if (!(feed > 0)) return void unread.add("moves with no feed");
    const min = mm / feed;
    cutMinutes += min;
    byFeed.set(Math.round(feed), (byFeed.get(Math.round(feed)) ?? 0) + min);
  };

  for (let line of text.split(/\r?\n/)) {
    line = line.replace(/\([^)]*\)/g, "").replace(/;.*$/, "").toUpperCase();
    if (!line.trim() || line.trim() === "%") continue;
    const words = [...line.matchAll(/([A-Z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/g)].map((m) => [m[1], Number(m[2])] as const);
    const at = new Map<string, number>(words.filter(([k]) => k !== "G" && k !== "M"));
    const gs = words.filter(([k]) => k === "G").map(([, v]) => v);
    let still = false; // a G on this line that uses the axes for something else
    for (const g of gs) {
      if (g === 20) unit = 25.4;
      else if (g === 21) unit = 1;
      else if (g === 90) relative = false;
      else if (g === 91) relative = true;
      else if (g >= 17 && g <= 19) plane = g;
      else if (g === 98) returnToR = false;
      else if (g === 99) returnToR = true;
      else if (g === 93 || g === 95) unread.add(`G${g} feeds`);
      else if (g === 4) {
        // P in milliseconds or seconds, by the controller; a whole number is milliseconds on most.
        const p = at.get("P") ?? 0;
        dwell += (at.get("X") ?? at.get("S") ?? (Number.isInteger(p) ? p / 1000 : p)) / 60;
        still = true;
      } else if (g === 28 || g === 30 || g === 53 || g === 10 || g === 92 || (g >= 52 && g < 53)) still = true;
      else if (g === 80) motion = -1;
      else if (g >= 0 && g <= 3 && Number.isInteger(g)) motion = g;
      else if (g >= 73 && g <= 89) {
        if (motion < 73) [holeZ, holeR] = [null, null];
        motion = g;
      }
    }
    if (at.has("T")) picked = `T${at.get("T")}`;
    for (const [k, v] of words) {
      if (k !== "M") continue;
      if (v === 6) {
        // A program that names its first tool again hasn't changed it.
        if (picked !== loaded || !picked) toolChanges++;
        loaded = picked;
        if (picked) tools.add(picked);
      } else if (v === 98 || v === 97) unread.add("subprograms");
    }
    if (at.has("F")) feed = at.get("F")! * unit;
    if (still || motion < 0) continue;

    if (motion >= 73) {
      if (at.has("R")) holeR = at.get("R")! * unit + (relative ? z : 0);
      if (at.has("Z")) holeZ = at.get("Z")! * unit + (relative ? (holeR ?? z) : 0);
      if (!["X", "Y", "Z"].some((k) => at.has(k)) || holeZ === null) continue;
      const nx = at.has("X") ? at.get("X")! * unit + (relative ? x : 0) : x;
      const ny = at.has("Y") ? at.get("Y")! * unit + (relative ? y : 0) : y;
      const top = holeR ?? z;
      rapidMm += Math.hypot(nx - x, ny - y) + Math.abs(z - top);
      cut(Math.abs(top - holeZ));
      // Pecking goes down again and again; its extra moves are quick but not counted.
      if (motion === 83 || motion === 73) unread.add("the extra moves of peck drilling");
      rapidMm += Math.abs((returnToR ? top : Math.max(z, top)) - holeZ);
      if (returnToR) z = top;
      [x, y] = [nx, ny];
      deepest = Math.min(deepest ?? holeZ, holeZ);
      moves++;
      continue;
    }

    if (!["X", "Y", "Z", "I", "J", "K"].some((k) => at.has(k))) continue;
    const to = (k: string, now: number) => (at.has(k) ? at.get(k)! * unit + (relative ? now : 0) : now);
    const [nx, ny, nz] = [to("X", x), to("Y", y), to("Z", z)];
    let mm = Math.hypot(nx - x, ny - y, nz - z);
    if (motion === 2 || motion === 3) {
      // In the arc's plane (u, v), with the third axis as a helix.
      const [u0, v0, w0, u1, v1, w1, iu, iv] =
        plane === 18 ? [z, x, y, nz, nx, ny, at.get("K"), at.get("I")] : plane === 19 ? [y, z, x, ny, nz, nx, at.get("J"), at.get("K")] : [x, y, z, nx, ny, nz, at.get("I"), at.get("J")];
      const chord = Math.hypot(u1 - u0, v1 - v0);
      let flat = chord;
      if (iu !== undefined || iv !== undefined) {
        const [cu, cv] = [u0 + (iu ?? 0) * unit, v0 + (iv ?? 0) * unit];
        const r = Math.hypot(u0 - cu, v0 - cv);
        const turn = Math.atan2(v1 - cv, u1 - cu) - Math.atan2(v0 - cv, u0 - cu);
        const sweep = chord < 1e-4 ? TAU : (((motion === 3 ? turn : -turn) % TAU) + TAU) % TAU;
        flat = r * sweep;
      } else if (at.has("R")) {
        const r = Math.abs(at.get("R")! * unit);
        const half = 2 * Math.asin(Math.min(1, chord / (2 * r || 1)));
        flat = r * (at.get("R")! < 0 ? TAU - half : half);
      }
      mm = Math.hypot(flat, w1 - w0);
    }
    if (motion === 0) rapidMm += mm;
    else {
      cut(mm);
      deepest = Math.min(deepest ?? nz, nz);
    }
    [x, y, z] = [nx, ny, nz];
    moves++;
  }
  // Not a program (a zip, a project file): nothing to say.
  if (moves < 5 || !cutMm) return null;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    cutMinutes: r2(cutMinutes),
    cutM: r2(cutMm / 1000),
    rapidM: r2(rapidMm / 1000),
    dwellMinutes: r2(dwell),
    toolChanges,
    tools: [...tools],
    feeds: [...byFeed].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([f, m]) => ({ feed: f, minutes: r2(m) })),
    deepestMm: deepest === null ? null : r2(deepest),
    unread: [...unread],
  };
}
