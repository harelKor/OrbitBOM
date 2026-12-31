
// The scanner's looks (Harel, 2026-12-27: "a futuristic scanner… green scanning animations on parts",
// and no circle to aim with). Two layers over the camera: a shader that draws the camera's own picture
// again, with the bench a little dimmer, the part in full colour, a laser running over it and its real edges
// lighting up behind the laser; and thin lines on top: brackets that close in on the part and a net
// between its corners. Orbit blue, a light picture and few dots (Harel, 2026-12-28). Where there's no WebGL only the lines are drawn. Only drawing here.

export type HudMode = "look" | "lock";
type Point = { x: number; y: number };
// What's lit, 0..1 of the frame: the part's box, a small map of it (`w` × `h` for the whole frame) and some of its corners. `of`: how
// it was found (sight.ts).
export type View = { of?: "mat" | "ring"; box: (Point & { w: number; h: number }) | null; mask: Float32Array | null; w: number; h: number; points: Point[] };

const BLUE = "30,64,255"; // Orbit blue as on dark
const SWEEP_MS = 1500; // the laser, one way
const LOCK_MS = 260; // the brackets' snap

const VERTEX = `attribute vec2 a; varying vec2 uv; void main(){ uv = vec2(a.x*.5+.5, .5-a.y*.5); gl_Position = vec4(a,0.,1.); }`;
const FRAGMENT = `precision highp float;
varying vec2 uv;
uniform sampler2D cam, part;
uniform vec2 res, texel;   // the canvas in px; the edge filter's step
uniform vec4 box;          // the part: x, y, w, h
uniform float t, has, lock, flash, sweep, way, dpr;
float grey(vec2 p){ return dot(texture2D(cam, p).rgb, vec3(.299,.587,.114)); }
void main(){
  vec3 c = texture2D(cam, uv).rgb;
  float g = dot(c, vec3(.299,.587,.114));
  float raw = texture2D(part, uv).r;
  float on = smoothstep(.35, .62, raw);

  // its real edges
  float tl=grey(uv+texel*vec2(-1.,-1.)), tc=grey(uv+texel*vec2(0.,-1.)), tr=grey(uv+texel*vec2(1.,-1.));
  float ml=grey(uv+texel*vec2(-1.,0.)),                                   mr=grey(uv+texel*vec2(1.,0.));
  float bl=grey(uv+texel*vec2(-1.,1.)),  bc=grey(uv+texel*vec2(0.,1.)),  br=grey(uv+texel*vec2(1.,1.));
  float gx = tr+2.*mr+br-tl-2.*ml-bl, gy = bl+2.*bc+br-tl-2.*tc-tr;
  float edge = smoothstep(.16, .7, length(vec2(gx, gy)));

  vec3 neon = vec3(.12, .25, 1.);
  // the bench steps back a little
  vec3 bench = mix(vec3(g), c, .85) * vec3(.88, .89, .93);
  vec3 col = mix(c, bench, has * (1. - on));

  // the laser: a thin bright line, and light that fades behind it
  float line = mix(sweep, box.y - .03 + sweep * (box.w + .06), has);
  float behind = (line - uv.y) * way * res.y / dpr;
  float inside = mix(.35, on, has);
  float across = mix(1., smoothstep(box.x-.05, box.x+.02, uv.x) * (1.-smoothstep(box.x+box.z-.02, box.x+box.z+.05, uv.x)), has);
  float beam = exp(-abs(behind) / 1.6) + .35 * exp(-abs(behind) / 9.);
  float trail = step(0., behind) * exp(-behind / mix(70., 95., has));
  float going = 1. - lock;
  col += neon * beam * (inside * .95 + .22 * has * across) * going;
  col += vec3(.35) * exp(-abs(behind) / 1.1) * inside * going; // a white heart, or blue is lost on metal
  col = mix(col, neon, trail * inside * .30 * going);
  col = mix(col, neon * (1. + .3 * g), edge * inside * clamp(.06 * has + trail * .7 * going + lock * .6, 0., 1.));

  // its outline
  float rim = pow(4. * raw * (1. - raw), 5.) * has;
  col = mix(col, neon, clamp(rim * (.62 + .16 * sin(t * 5.) * going + .3 * lock), 0., 1.));
  col += neon * (flash * on * .55 + flash * .10);
  gl_FragColor = vec4(col, 1.);
}`;

function shader(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.warn("Scan's light:", gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, make(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
  gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(gl.getAttribLocation(p, "a"));
  gl.vertexAttribPointer(gl.getAttribLocation(p, "a"), 2, gl.FLOAT, false, 0, 0);
  const tex = [0, 1].map((unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return unit;
  });
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const u = (name: string) => gl.getUniformLocation(p, name);
  gl.uniform1i(u("cam"), tex[0]);
  gl.uniform1i(u("part"), tex[1]);
  const at = Object.fromEntries(["res", "texel", "box", "t", "has", "lock", "flash", "sweep", "way", "dpr"].map((n) => [n, u(n)]));
  let bytes = new Uint8Array(1);
  gl.activeTexture(gl.TEXTURE1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 1, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, bytes);
  let drawn: Float32Array | null = null;
  return (video: HTMLVideoElement, view: View, n: { box: number[]; t: number; has: number; lock: number; flash: number; sweep: number; way: number; dpr: number }) => {
    if (gl.isContextLost()) return false;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    if (view.mask && view.mask !== drawn) {
      drawn = view.mask;
      if (bytes.length !== drawn.length) bytes = new Uint8Array(drawn.length);
      for (let i = 0; i < drawn.length; i++) bytes[i] = drawn[i] * 255;
      gl.activeTexture(gl.TEXTURE1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, view.w, view.h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, bytes);
    }
    gl.uniform2f(at.res, canvas.width, canvas.height);
    // About a pixel and a half on screen, whatever the camera sends.
    gl.uniform2f(at.texel, (1.4 * n.dpr) / canvas.width, (1.4 * n.dpr) / canvas.height);
    gl.uniform4f(at.box, n.box[0], n.box[1], n.box[2], n.box[3]);
    for (const k of ["t", "has", "lock", "flash", "sweep", "way", "dpr"] as const) gl.uniform1f(at[k], n[k]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  };
}

type Dot = Point & { life: number; seen: boolean };
const ease = (x: number) => 1 - (1 - x) ** 3;

export function startHud(glass: HTMLCanvasElement, lines: HTMLCanvasElement) {
  const light = shader(glass);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const g = lines.getContext("2d")!;
  let has = 0;
  let mode: HudMode = "look";
  let lockedAt = 0;
  let before = 0;
  let from: View["points"] | null = null;
  let dots: Dot[] = [];
  const b = [0.25, 0.25, 0.5, 0.5]; // the brackets, easing after the part

  return {
    lock() {
      if (mode === "lock") return;
      mode = "lock";
      lockedAt = performance.now();
    },
    look() {
      mode = "look";
    },
    // Where the part's top middle is, 0..1, for the label over it.
    top: () => ({ x: b[0] + b[2] / 2, y: b[1], shown: has > 0.5 }),
    draw(video: HTMLVideoElement, view: View, now: number) {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      const w = Math.round(video.clientWidth * dpr);
      const h = Math.round(video.clientHeight * dpr);
      if (!w || !h) return;
      for (const c of [glass, lines]) if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
      const dt = Math.min(60, now - before || 16);
      before = now;
      const k = (ms: number) => 1 - Math.exp(-dt / ms);
      has += ((view.box ? 1 : 0) - has) * k(view.box ? 110 : 180);
      if (view.box) [view.box.x, view.box.y, view.box.w, view.box.h].forEach((v, i) => (b[i] += (v - b[i]) * k(has < 0.3 ? 40 : 90)));
      const locked = mode === "lock";
      const snap = locked ? ease(Math.min(1, (now - lockedAt) / LOCK_MS)) : 0;
      const flash = locked && !calm ? Math.max(0, 1 - (now - lockedAt) / 320) : 0;
      const turn = now / (has > 0.5 ? SWEEP_MS : SWEEP_MS * 1.8);
      const way = Math.floor(turn) % 2 ? -1 : 1;
      const part = turn % 1;
      const run = part < 0.5 ? 2 * part * part : 1 - (2 - 2 * part) ** 2 / 2;
      const sweep = calm ? -1 : way > 0 ? run : 1 - run;
      const lit = light?.(video, view, { box: b, t: calm ? 0 : now / 1000, has, lock: snap, flash, sweep, way, dpr }) ?? false;
      glass.style.opacity = lit ? "1" : "0";

      g.clearRect(0, 0, w, h);
      if (!lit && !calm) {
        // No WebGL: the laser alone.
        const y = (b[1] + b[3] * sweep) * h;
        g.fillStyle = `rgba(${BLUE},${0.8 * has})`;
        g.fillRect(b[0] * w, y, b[2] * w, 2 * dpr);
      }
      if (has < 0.02) {
        dots = [];
        return;
      }
      net(view, dt, w, h, dpr, snap);
      brackets(now, w, h, dpr, snap);
    },
  };

  // The net between the part's corners. A corner found again keeps its dot, so they ride along with the
  // part; a new one fades in and a lost one out.
  function net(view: View, dt: number, w: number, h: number, dpr: number, snap: number) {
    if (view.points !== from) {
      from = view.points;
      dots.forEach((d) => (d.seen = false));
      for (const p of from) {
        const near = dots.filter((d) => !d.seen).reduce<Dot | null>((m, d) => (Math.hypot(d.x - p.x, d.y - p.y) < (m ? Math.hypot(m.x - p.x, m.y - p.y) : 0.05) ? d : m), null);
        if (near) Object.assign(near, { x: near.x + (p.x - near.x) * 0.6, y: near.y + (p.y - near.y) * 0.6, seen: true });
        else dots.push({ ...p, life: 0, seen: true });
      }
    }
    for (const d of dots) d.life = Math.min(1, Math.max(0, d.life + (d.seen ? dt / 260 : -dt / 220)));
    dots = dots.filter((d) => d.life > 0 || d.seen);
    g.lineWidth = dpr;
    const done = new Set<number>();
    dots.forEach((d, i) => {
      dots
        .map((o, j) => ({ o, j, far: Math.hypot((o.x - d.x) * w, (o.y - d.y) * h) }))
        .filter((n) => n.j !== i)
        .sort((m, n) => m.far - n.far)
        .slice(0, 2)
        .forEach(({ o, j }) => {
          const key = Math.min(i, j) * 1000 + Math.max(i, j);
          if (done.has(key)) return;
          done.add(key);
          g.strokeStyle = `rgba(${BLUE},${(0.3 + 0.35 * snap) * Math.min(d.life, o.life) * has})`;
          g.beginPath();
          g.moveTo(d.x * w, d.y * h);
          g.lineTo(o.x * w, o.y * h);
          g.stroke();
        });
    });
    for (const d of dots) {
      g.fillStyle = `rgba(214,224,255,${0.95 * d.life * has})`;
      g.beginPath();
      g.arc(d.x * w, d.y * h, (1.5 + 1.8 * (1 - d.life)) * dpr, 0, 7);
      g.fill();
    }
  }

  function brackets(now: number, w: number, h: number, dpr: number, snap: number) {
    const breathe = calm ? 0 : Math.sin(now / 420) * 2.5;
    const gap = (16 + breathe) * (1 - snap) * dpr + 5 * dpr;
    const x0 = Math.max(4 * dpr, b[0] * w - gap);
    const y0 = Math.max(4 * dpr, b[1] * h - gap);
    const x1 = Math.min(w - 4 * dpr, (b[0] + b[2]) * w + gap);
    const y1 = Math.min(h - 4 * dpr, (b[1] + b[3]) * h + gap);
    const arm = Math.max(12 * dpr, Math.min(x1 - x0, y1 - y0) * (0.17 + 0.05 * snap));
    g.save();
    g.globalAlpha = has;
    g.strokeStyle = `rgb(${BLUE})`;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.lineWidth = (2.5 + 1.5 * snap) * dpr;
    g.shadowColor = `rgba(${BLUE},.9)`;
    g.shadowBlur = (7 + 9 * snap) * dpr;
    g.beginPath();
    for (const [x, y, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x1, y1, -1, -1], [x0, y1, 1, -1]]) {
      g.moveTo(x + sx * arm, y);
      g.lineTo(x, y);
      g.lineTo(x, y + sy * arm);
    }
    g.stroke();
    // Fine ticks down the sides, like a gauge.
    g.shadowBlur = 0;
    g.lineWidth = dpr;
    g.strokeStyle = `rgba(${BLUE},.45)`;
    g.beginPath();
    for (let i = 1; i < 12; i++) {
      const y = y0 + arm + ((y1 - y0 - 2 * arm) * i) / 12;
      const long = (i % 4 ? 4 : 8) * dpr;
      g.moveTo(x0, y);
      g.lineTo(x0 + long, y);
      g.moveTo(x1, y);
      g.lineTo(x1 - long, y);
    }
    g.stroke();
    g.restore();
  }
}
export type Hud = ReturnType<typeof startHud>;
