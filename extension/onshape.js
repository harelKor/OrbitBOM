// Runs inside Onshape's own page. The only file that knows Onshape's inside names: when Onshape changes them, this
// is what to fix (how each was found: NOTES.md). It holds no key: the page can see all of it. What may change a
// document is the short list in WRITES, in the open document only. It talks to ui.js with window messages.
(() => {
  if (window.__orbitOnshape) return;
  const TAG = "orbitparts";
  let injector = null;
  const service = (name) => injector.get(name);
  const shortcuts = () => service("OnshapeShortcutHandlerService");
  const viewer = () => shortcuts().getActiveViewer();
  const tryOr = (fn, other = null) => {
    try {
      return fn() ?? other;
    } catch {
      return other;
    }
  };
  const post = (type, data) => window.postMessage({ tag: TAG, from: "onshape", type, data }, location.origin);

  // Onshape's own requests, as the signed-in person. They don't count toward the team's yearly calls.
  async function send(method, path, data) {
    const res = await service("$http")({ method, url: `/api/v14${path}`, data }).catch((e) => ({ failed: true, status: e.status, said: e.data?.message }));
    if (res.failed) throw new Error(res.said ? `Onshape: ${String(res.said).slice(0, 300)}` : `Onshape answered ${res.status || "nothing"}.`);
    return res.data;
  }
  const get = (path) => send("GET", path);

  // What a page of ours may ask for by address: reading documents, and these changes to the open workspace.
  const ID = "[0-9a-f]{24}";
  const READS = new RegExp(`^/(documents|partstudios|assemblies|parts|metadata|elements)/(d/)?${ID}(/|$)(?!acl|permission|share)[^#]*$`, "i");
  const WRITES = [
    ["POST", "/elements/d/D/w/W/e/E/updatereferences"],
    ["POST", "/partstudios/d/D/w/W"],
    ["POST", "/assemblies/d/D/w/W"],
    ["POST", "/partstudios/d/D/w/W/e/E/features"],
    ["POST", "/partstudios/d/D/w/W/e/E/features/featureid/F"],
    ["DELETE", "/partstudios/d/D/w/W/e/E/features/featureid/F"],
    ["POST", "/assemblies/d/D/w/W/e/E/transformedinstances"],
    ["POST", "/assemblies/d/D/w/W/e/E/occurrencetransforms"],
    ["POST", "/assemblies/d/D/w/W/e/E/features"],
    ["DELETE", "/assemblies/d/D/w/W/e/E/features/featureid/F"],
    ["DELETE", "/assemblies/d/D/w/W/e/E/instance/nodeid/F"],
    ["POST", "/documents/d/D/versions"],
    ["POST", "/metadata/d/D/w/W/e/E/p"],
    ["POST", "/metadata/d/D/w/W/e/E/p/F"],
  ];
  function mayCall(method, path, here) {
    if (method === "GET") return READS.test(path);
    if (here.wvm !== "w") return false;
    return WRITES.some(([m, like]) => m === method && new RegExp(`^${like.replace("/D", `/${here.did}`).replace("/W", `/${here.wvmid}`).replace("/E", `/${ID}`).replace("/F", "/[^/?#]+")}$`).test(path));
  }

  // What's open, from the address: document, workspace / version, and the tab.
  function place() {
    const m = location.pathname.match(/^\/documents\/(\w+)\/(w|v|m)\/(\w+)\/e\/(\w+)/);
    if (!m) return null;
    const kind = tryOr(() => shortcuts().getIsInAssembly(), false) ? "assembly" : tryOr(() => shortcuts().getIsInPartStudio(), false) ? "partstudio" : "other";
    return { server: location.origin, did: m[1], wvm: m[2], wvmid: m[3], eid: m[4], kind };
  }
  const pathOf = (p) => `d/${p.did}/${p.wvm}/${p.wvmid}/e/${p.eid}`;

  // An assembly's parts: which Part Studio and part each instance is, and where its copies were put. Read when the
  // tab opens and again when something turns up that isn't in it (a part just inserted), at most every few seconds.
  const NONE = { of: "", instances: new Map(), copies: [], at: 0 };
  let asm = NONE;
  let reading = null; // whoever asks meanwhile waits for the same answer
  const AGAIN_MS = 4000;
  async function readAssembly(p, fresh) {
    if (reading) await reading;
    if (!fresh && asm.of === pathOf(p) && Date.now() - asm.at < AGAIN_MS) return;
    reading ??= readNow(pathOf(p)).finally(() => (reading = null));
    await reading;
  }
  async function readNow(of) {
    try {
      const d = await get(`/assemblies/${of}`);
      const instances = new Map();
      for (const i of [d.rootAssembly, ...(d.subAssemblies ?? [])].flatMap((a) => a.instances ?? [])) if (i.type === "Part" && i.partId) instances.set(i.id, { key: `${i.documentId}:${i.elementId}:${i.partId}`, partId: i.partId, name: i.name, from: { did: i.documentId, wvm: i.documentVersion ? "v" : "m", wvmid: i.documentVersion ?? i.documentMicroversion, eid: i.elementId, partId: i.partId, configuration: i.fullConfiguration ?? i.configuration ?? "" } });
      const places = (d.rootAssembly.occurrences ?? []).flatMap((o) => {
        const i = instances.get(o.path.at(-1));
        return i ? [{ ...i, path: o.path, t: o.transform, drawn: null }] : [];
      });
      asm = { of, instances, copies: places, at: Date.now() };
      bound = -1;
    } catch {
      asm = { ...(asm.of === of ? asm : NONE), of, at: Date.now() };
    }
  }

  // A drawn copy of a part: its place in the model (column-major 4x4, metres).
  function drawn() {
    const all = viewer().getBodyManager().occurrences;
    return all instanceof Map ? [...all.entries()] : Object.entries(all);
  }
  const transformOf = (copy) => tryOr(() => Array.from(copy.getOccurrenceData().getTransform()));
  const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const times = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
  const back = (m, p) => {
    const d = [p[0] - m[12], p[1] - m[13], p[2] - m[14]];
    return [0, 1, 2].map((c) => m[c * 4] * d[0] + m[c * 4 + 1] * d[1] + m[c * 4 + 2] * d[2]);
  };
  const columns = (rows) => [0, 1, 2, 3].flatMap((c) => [0, 1, 2, 3].map((r) => rows[r * 4 + c])); // the API's are row-major
  const partOf = (drawnKey) => drawnKey.slice(drawnKey.indexOf(".") + 1);

  // Which drawn copy each of the assembly's copies is: the same part id at the same place. Once found it's followed
  // as it moves.
  let bound = -1;
  function bind() {
    const all = drawn();
    if (all.length === bound) return;
    bound = all.length;
    const free = all.map(([k, c]) => ({ partId: partOf(k), copy: c, t: transformOf(c) })).filter((x) => x.t);
    for (const c of asm.copies) {
      const t = columns(c.t);
      const i = free.findIndex((f) => f.partId === c.partId && f.t.every((x, n) => Math.abs(x - t[n]) < 1e-5));
      c.drawn = i < 0 ? null : free.splice(i, 1)[0].copy;
    }
  }
  // Where the copies of a part are now.
  function placesOf(key, here) {
    if (here.kind === "partstudio") return key.startsWith(`${here.did}:${here.eid}:`) ? [IDENTITY] : [];
    bind();
    return asm.copies.filter((c) => c.key === key).map(placeOfCopy);
  }
  const placeOfCopy = (c) => (c.drawn && transformOf(c.drawn)) || columns(c.t);
  function copyAt(path) {
    bind();
    return asm.copies.find((c) => c.path.length === path.length && c.path.every((x, i) => x === path[i]));
  }

  const selections = () => service("SelectionService").constructor.getCurrentSelections() ?? [];
  const mm = (p) => p && p.map((x) => x * 1000);
  function camera() {
    const c = viewer().getCamera();
    const box = document.getElementById("canvas").getBoundingClientRect();
    return { view: Array.from(c.viewMatrix), projection: Array.from(c.projectionMatrix), aspect: box.width / box.height };
  }

  const ours = new Map(); // by entity id: what `select` was asked to pick last
  const MOST = 300; // picks told at once; where each one is only for the first ones, as Onshape takes its time to say
  function describe(s, here, where = true) {
    const is = (name) => tryOr(() => s[name](), false);
    let kind = is("isFace") ? "face" : is("isEdge") ? "edge" : is("isVertex") ? "vertex" : is("isBody") ? "part" : "other";
    const shape = is("isCylinder") ? "cylinder" : is("isCircle") ? "circle" : is("isPlanarFace") ? "plane" : is("isLine") ? "line" : null;
    const partId = tryOr(() => s.getPartId()) || null;
    const path = tryOr(() => (Array.isArray(s.occurrence) ? s.occurrence : (s.occurrence.path ?? s.occurrence.getPath?.())));
    const point = partId && where ? tryOr(() => Array.from(viewer().retrieveSelectionPosition(s)).slice(0, 3)) : null;
    let key = null;
    let from = null;
    let name = tryOr(() => s.getName?.() ?? s.name) || null;
    let local = null;
    if (here.kind === "partstudio" && partId) {
      key = `${here.did}:${here.eid}:${partId}`;
      from = { did: here.did, wvm: here.wvm, wvmid: here.wvmid, eid: here.eid, partId, configuration: "" };
      local = point;
    } else if (here.kind === "assembly" && path?.length) {
      const i = asm.instances.get(path.at(-1));
      if (i) {
        key = i.key;
        from = i.from;
        name = i.name;
        // Its own frame, by the place of the very copy it was picked on.
        const copy = point && copyAt(path);
        if (copy) local = back(placeOfCopy(copy), point);
      } else if (partId) void readAssembly(here).then(() => (lastSelection = ""));
    }
    // An edge we picked from code comes without what Onshape knows about a clicked one: we know what we asked for.
    const own = kind === "other" && ours.get(tryOr(() => s.selectionId) ?? "");
    if (own) [kind, key] = [own.kind ?? "edge", key ?? own.key ?? null];
    // A row of an assembly's list, or a copy picked from code: the whole part.
    else if (kind === "other" && here.kind === "assembly" && key) kind = "part";
    return { kind, shape, key, name, world: mm(point), local: mm(local), entity: kind === "face" || kind === "edge" || kind === "vertex" ? (tryOr(() => s.selectionId) ?? null) : null, path: path ?? null, from };
  }
  // What Onshape writes about the pick in the corner ("Diameter:5.200mm").
  const measure = () => [...document.querySelectorAll(".measurement-item")].filter((e) => e.offsetWidth).map((e) => e.innerText).join("\n").slice(0, 400);

  // A point of the model (metres) on the screen, or null when it's out of view.
  const eye = () => ({ c: viewer().getCamera(), box: document.getElementById("canvas").getBoundingClientRect() });
  function toScreen(point, { c, box } = eye()) {
    const full = (m, u) => [0, 1, 2, 3].map((r) => m[r] * u[0] + m[4 + r] * u[1] + m[8 + r] * u[2] + m[12 + r] * u[3]);
    const p = full(c.projectionMatrix, full(c.viewMatrix, [...point, 1]));
    if (p[3] <= 0 || Math.abs(p[0] / p[3]) > 1 || Math.abs(p[1] / p[3]) > 1) return null;
    return [Math.round(box.left + ((p[0] / p[3] + 1) / 2) * box.width), Math.round(box.top + ((1 - p[1] / p[3]) / 2) * box.height)];
  }

  // Pins follow their part. With several copies, the one nearest to where the comment was written.
  let pins = [];
  function pinPoint(p, here) {
    const world = p.world && here.kind === "assembly" ? p.world.map((x) => x / 1000) : null;
    const local = p.local?.map((x) => x / 1000);
    const at = p.key ? placesOf(p.key, here) : [];
    if (p.key && !at.length) return null; // its part isn't in this tab
    if (local && at.length) {
      const spots = at.map((t) => times(t, local));
      const far = (s) => (world ? Math.hypot(...s.map((x, i) => x - world[i])) : 0);
      return spots.reduce((a, b) => (far(b) < far(a) ? b : a));
    }
    if (world) return world;
    // Written on a part as a whole: its middle.
    const copy = !p.key ? null : here.kind === "partstudio" ? drawn().find(([k]) => partOf(k) === p.key.split(":")[2])?.[1] : asm.copies.find((c) => c.key === p.key && c.drawn)?.drawn;
    return copy ? tryOr(() => Array.from(copy.getCenter()).slice(0, 3)) : null;
  }
  // A pin stands on its point: too near the top, it would lie over Onshape's toolbar.
  const PIN_HIGH = 28;
  const pinAt = (point, from) => {
    const at = toScreen(point, from);
    return at && at[1] - PIN_HIGH > from.box.top ? at : null;
  };
  let lastPins = "";
  function draw() {
    requestAnimationFrame(draw);
    tryOr(paint);
    if (!pins.length && !lastPins) return;
    const here = place();
    const from = here && here.kind !== "other" ? tryOr(eye) : null; // measured once a frame, not once a pin
    const now = pins.map((p) => ({ id: p.id, at: from && tryOr(() => pinAt(pinPoint(p, here), from)) }));
    const text = pins.length ? JSON.stringify(now) : "";
    if (text === lastPins) return;
    lastPins = text;
    post("pins", now);
  }

  // Status dots on the rows of Onshape's own list. Only an attribute and our style sheet: Onshape draws its rows
  // again whenever it likes, and never sees ours.
  const marksOf = { strip: [], window: null }; // the window's, while it gives any, instead of the strip's
  let marks = new Map();
  const sheet = document.createElement("style");
  function dots(here) {
    const keyOf = (id) => (here.kind === "assembly" ? asm.instances.get(id)?.key : `${here.did}:${here.eid}:${id}`);
    for (const row of document.querySelectorAll(".os-list-item[data-id]")) {
      const color = (marks.size && marks.get(keyOf(row.dataset.id))) || "";
      if ((row.dataset.orbit ?? "") === color) continue;
      if (color) row.dataset.orbit = color;
      else delete row.dataset.orbit;
    }
  }
  function setMarks(list) {
    marks = new Map(list.map((m) => [m.key, m.color]));
    const colors = [...new Set(marks.values())].filter((c) => /^#[0-9a-f]{3,8}$/i.test(c));
    sheet.textContent =
      `.os-list-item[data-orbit]::after{content:"";position:absolute;left:5px;top:50%;width:8px;height:8px;margin-top:-4px;border-radius:50%;box-shadow:0 0 0 1px #0006;pointer-events:none}` +
      colors.map((c) => `.os-list-item[data-orbit="${c}"]::after{background:${c}}`).join("");
    if (!sheet.isConnected) document.head.append(sheet);
  }

  // ── Drawing over the model ──
  // Shapes our pages send (neighbour systems, what an update changes), on a canvas of our own over Onshape's, moved
  // by Onshape's camera in the same frame. Metres, in the tab's frame. An item: `shape`, `t` (4x4 row-major), `color`,
  // `alpha`; `behind`: how strong it is where a mask hides it; `mask`: not seen, hides what's behind it (the open
  // system's own parts, as Onshape's depth can't be read). `lines`: its edges only.
  const layers = new Map(); // "strip neighbours" → { shapes: Map(id → buffers), items }
  let pen = null;
  let layersMoved = false;
  let lastPaint = "";
  function makePen() {
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position:absolute;pointer-events:none";
    canvas.dataset.orbitparts = "";
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: true });
    if (!gl) return null;
    const part = (type, text) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, text);
      gl.compileShader(sh);
      return sh;
    };
    const program = gl.createProgram();
    gl.attachShader(program, part(gl.VERTEX_SHADER, "#version 300 es\nlayout(location=0) in vec3 p;uniform mat4 v,q,m;uniform float near;out vec3 e;void main(){vec4 x=v*m*vec4(p,1.);e=x.xyz;gl_Position=q*x;gl_Position.z-=near*gl_Position.w;}"));
    // Lit from the eye by each triangle's own slope: no normals to send.
    gl.attachShader(program, part(gl.FRAGMENT_SHADER, "#version 300 es\nprecision highp float;in vec3 e;uniform vec4 c;uniform float flat_;out vec4 o;void main(){vec3 n=normalize(cross(dFdx(e),dFdy(e)));float l=mix(.45+.55*abs(n.z),1.,flat_);o=vec4(c.rgb*l*c.a,c.a);}"));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    const at = Object.fromEntries(["v", "q", "m", "c", "near", "flat_"].map((n) => [n, gl.getUniformLocation(program, n)]));
    canvas.addEventListener("webglcontextlost", () => {
      canvas.remove();
      pen = null;
      for (const l of layers.values()) for (const sh of l.shapes.values()) sh.made = null;
      layersMoved = true;
    });
    return { canvas, gl, at };
  }
  function buffersOf(gl, shape) {
    if (shape.made) return shape.made;
    const buffers = [];
    const buffer = () => buffers[buffers.push(gl.createBuffer()) - 1];
    const vao = (data, index) => {
      const v = gl.createVertexArray();
      gl.bindVertexArray(v);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      if (index) {
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
      }
      return v;
    };
    shape.made = { faces: vao(shape.positions, shape.index), count: shape.index.length, edges: shape.edges?.length ? vao(shape.edges) : null, points: (shape.edges?.length ?? 0) / 3, buffers };
    return shape.made;
  }
  // Graphics memory isn't given back by itself in time.
  function letGo(shape) {
    if (!shape?.made || !pen) return;
    for (const v of [shape.made.faces, shape.made.edges]) if (v) pen.gl.deleteVertexArray(v);
    for (const b of shape.made.buffers) pen.gl.deleteBuffer(b);
    shape.made = null;
  }
  // A ball round the shape: what's off the screen or smaller than a pixel isn't drawn.
  function ballOf(shape) {
    if (shape.ball) return shape.ball;
    const [lo, hi] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    for (let i = 0; i < shape.positions.length; i++) {
      const x = shape.positions[i];
      if (x < lo[i % 3]) lo[i % 3] = x;
      if (x > hi[i % 3]) hi[i % 3] = x;
    }
    shape.ball = [...lo.map((x, i) => (x + hi[i]) / 2), Math.hypot(...lo.map((x, i) => hi[i] - x)) / 2];
    return shape.ball;
  }
  const through = (m, [x, y, z]) => [0, 1, 2, 3].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]);
  function onScreen({ i, sh }, v, q, width) {
    const ball = ballOf(sh);
    const e = through(v, through(i.columns, ball));
    const c = through(q, e);
    const [r, w] = [ball[3], Math.max(c[3], 1e-6)];
    if (c[3] + r <= 0) return false;
    if (c[3] < r && Math.abs(q[11]) > 0) return true; // the eye is in or beside it
    return Math.abs(c[0]) - r * Math.hypot(q[0], q[11]) < w && Math.abs(c[1]) - r * Math.hypot(q[5], q[11]) < w && (r * Math.abs(q[0]) * width) / w > 1;
  }
  // Onshape's projection with a depth of our own: its is only as deep as the open tab's parts, which would cut a
  // bigger neighbour open.
  function deepEnough(all, v, q) {
    let [close, far] = [Infinity, -Infinity];
    for (const { i, sh } of all) {
      const ball = ballOf(sh);
      const d = -through(v, through(i.columns, ball))[2];
      close = Math.min(close, d - ball[3]);
      far = Math.max(far, d + ball[3]);
    }
    const own = new Float32Array(q);
    if (!(far > close)) return own;
    const spare = (far - close) * 0.01;
    far += spare;
    if (Math.abs(q[11]) > 0) {
      if (far <= 0) return own;
      close = Math.max(close - spare, far / 1000); // never behind the eye
      own[10] = -(far + close) / (far - close);
      own[14] = (-2 * far * close) / (far - close);
    } else {
      close -= spare;
      own[10] = -2 / (far - close);
      own[14] = -(far + close) / (far - close);
    }
    return own;
  }
  const MANY = 500; // items: from here the picture is a simpler one while the camera turns
  let settle = 0;
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  function paint() {
    const any = [...layers.values()].some((l) => l.items.length);
    if (!any) {
      if (pen?.canvas.isConnected) pen.canvas.remove();
      lastPaint = "";
      return;
    }
    const here = place();
    const under = document.getElementById("canvas");
    if (!here || here.kind === "other" || !under || !(pen ??= makePen())) return;
    const { canvas, gl, at } = pen;
    if (canvas.previousElementSibling !== under) under.after(canvas);
    const cam = viewer().getCamera();
    const now = `${under.width} ${under.height} ${under.offsetLeft} ${under.offsetTop} ${under.offsetWidth} ${under.offsetHeight} ${here.eid} ${cam.viewMatrix.join()} ${cam.projectionMatrix.join()}`;
    if (now === lastPaint && !layersMoved) return;
    const turning = now !== lastPaint && !!lastPaint && !layersMoved;
    lastPaint = now;
    layersMoved = false;
    if (canvas.width !== under.width || canvas.height !== under.height) Object.assign(canvas, { width: under.width, height: under.height });
    Object.assign(canvas.style, { left: `${under.offsetLeft}px`, top: `${under.offsetTop}px`, width: `${under.offsetWidth}px`, height: `${under.offsetHeight}px` });
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniformMatrix4fv(at.v, false, cam.viewMatrix);
    const all = [...layers.values()].filter((l) => l.eid === here.eid).flatMap((l) => l.items.map((i) => ({ i, sh: l.shapes.get(i.shape) }))).filter((x) => x.sh && onScreen(x, cam.viewMatrix, cam.projectionMatrix, canvas.width));
    gl.uniformMatrix4fv(at.q, false, deepEnough(all, cam.viewMatrix, cam.projectionMatrix));
    const quick = turning && all.length > MANY;
    clearTimeout(settle);
    if (quick) settle = setTimeout(() => (layersMoved = true), 150); // all of it once it stands still
    const one = ({ i, sh }, what) => {
      const made = buffersOf(gl, sh);
      gl.uniformMatrix4fv(at.m, false, i.columns);
      if (what === "edges") {
        if (!made.edges) return;
        gl.bindVertexArray(made.edges);
        gl.drawArrays(gl.LINES, 0, made.points);
      } else {
        gl.bindVertexArray(made.faces);
        gl.drawElements(gl.TRIANGLES, made.count, gl.UNSIGNED_INT, 0);
      }
    };
    const pass = (list, { color, depth, test, near = 0, flat = 0, alpha, what }) => {
      gl.colorMask(color, color, color, color);
      gl.depthMask(depth);
      gl.depthFunc(test);
      (color ? gl.enable : gl.disable).call(gl, gl.BLEND);
      gl.uniform1f(at.near, near);
      gl.uniform1f(at.flat_, flat);
      for (const x of list) {
        const a = alpha?.(x.i) ?? 1;
        if (!(a > 0)) continue;
        gl.uniform4f(at.c, ...(x.i.rgb ??= rgb(x.i.color ?? "#000000")), a);
        one(x, what);
      }
    };
    const masks = all.filter((x) => x.i.mask);
    const seen = all.filter((x) => !x.i.mask);
    const solid = seen.filter((x) => !x.i.lines);
    pass(masks, { color: false, depth: true, test: gl.LESS });
    // Behind your parts: faint. In front: the nearest face only, so a see-through part isn't a muddle of its insides.
    if (masks.length && !quick) pass(solid.filter((x) => x.i.behind), { color: true, depth: false, test: gl.GREATER, alpha: (i) => i.behind });
    pass(solid, { color: false, depth: true, test: gl.LESS });
    pass(solid, { color: true, depth: false, test: gl.LEQUAL, near: 1e-6, alpha: (i) => i.alpha ?? 1 });
    pass(quick ? seen.filter((x) => x.i.lines) : seen, { color: true, depth: false, test: gl.LEQUAL, near: 2e-5, flat: 0.6, alpha: (i) => Math.min(1, (i.lines ? 1 : 0.35) * (i.alpha ?? 1) + 0.15), what: "edges" });
    gl.bindVertexArray(null);
  }
  const floats = (x) => x instanceof Float32Array && x.length % 3 === 0;
  // `shapes` add to the layer's; `items` replace its items. Shapes no item draws any more are let go.
  function setLayer(name, { shapes = [], items = [], eid }) {
    const layer = layers.get(name) ?? { shapes: new Map(), items: [], eid };
    layer.eid = eid;
    for (const sh of shapes) if (floats(sh.positions) && sh.index instanceof Uint32Array) {
      letGo(layer.shapes.get(sh.id));
      layer.shapes.set(sh.id, { positions: sh.positions, index: sh.index, edges: floats(sh.edges) ? sh.edges : null, made: null });
    }
    layer.items = items.filter((i) => Array.isArray(i.t) && i.t.length === 16 && (i.mask || /^#[0-9a-f]{6}$/i.test(i.color))).map((i) => ({ ...i, columns: new Float32Array(columns(i.t)) }));
    const used = new Set(layer.items.map((i) => i.shape));
    for (const [id, sh] of layer.shapes)
      if (!used.has(id)) {
        letGo(sh);
        layer.shapes.delete(id);
      }
    if (layer.items.length) layers.set(name, layer);
    else layers.delete(name);
    layersMoved = true;
  }

  // The 3D view as it is now, with what we draw over it, and no menus.
  async function picture() {
    const under = document.getElementById("canvas");
    const take = () => {
      const out = document.createElement("canvas");
      out.width = under.width;
      out.height = under.height;
      const g = out.getContext("2d");
      g.fillStyle = isDark() ? "#333333" : "#ffffff"; // Onshape's background is the page behind its canvas
      g.fillRect(0, 0, out.width, out.height);
      viewer().draw?.();
      g.drawImage(under, 0, 0);
      if (pen?.canvas.isConnected) {
        lastPaint = "";
        paint();
        g.drawImage(pen.canvas, 0, 0);
      }
      return out;
    };
    const shot = take(); // drawn and read in one go, before the browser clears it
    const view = tryOr(camera);
    return { dataUrl: shot.toDataURL("image/jpeg", 0.9), w: shot.width, h: shot.height, view };
  }

  // ── Onshape's own code ──
  // Its page's modules: found by what's written in them, never by their number, which changes with every release.
  let load = null;
  const modules = () => {
    if (!load) window[Object.keys(window).find((k) => k.startsWith("webpackChunk"))].push([[`orbitparts${Date.now()}`], {}, (r) => (load = r)]);
    return load;
  };
  function inModules(written, wanted) {
    const all = modules();
    for (const id of Object.keys(all.m)) {
      if (!written(Function.prototype.toString.call(all.m[id]))) continue;
      const found = wanted(Object.values(all(id)));
      if (found) return found;
    }
    return null;
  }

  // ── Picking from our side ──
  // Onshape's own class of a pick.
  let Selection = null;
  function selectionClass() {
    Selection ??= [tryOr(() => selections()[0]?.constructor)].find((c) => c?.createOccurrenceSelection) ?? inModules((text) => text.length <= 400_000 && text.includes("suppressInteriorHighlight") && text.includes("createOccurrenceSelection("), (all) => all.find((x) => x?.createOccurrenceSelection));
    if (!Selection) throw new Error("Onshape changed how picking works.");
    return Selection;
  }
  const bodyType = () => {
    const S = selectionClass();
    for (let t = 0; t < 40; t++) if (tryOr(() => new S(t, "x", null, {}).isBody(), false)) return t;
    return null;
  };
  // What `select` takes: a part (`key`, or the very copy by `path`), or a face / edge / corner of it (`entity`).
  function toPicks({ key, path, entity }, here) {
    const S = selectionClass();
    if (here.kind === "partstudio") {
      const partId = key?.split(":")[2];
      if (entity) return [new S(0, entity, null, { bodyMetaData: null })];
      return [new S(bodyType(), partId, null, {})];
    }
    const copies = path ? [{ path }] : asm.copies.filter((c) => c.key === key);
    const model = S.getActiveAssemblyModel();
    return copies.map((c) => {
      const whole = S.createOccurrenceSelection({ topLevelOnly: false, includePattern: false, solidOrCompositeBodyOnly: false }, c.path, model);
      return entity && whole ? new S(0, entity, whole.occurrence, { occurrenceTypes: whole.occurrenceTypes, partStudioInstanceType: whole.partStudioInstanceType }) : whole;
    });
  }
  function select(items, here, add) {
    const service_ = service("SelectionService");
    if (!add) service_.clearSelectionList();
    if (!add) ours.clear();
    for (const x of items) if (x.entity) ours.set(x.entity, { key: x.key, kind: x.kind });
    let n = 0;
    for (const item of items.slice(0, 300))
      for (const pick of tryOr(() => toPicks(item, here), []).filter(Boolean)) {
        service_.updateSelectionList(pick, false);
        n++;
      }
    return n;
  }

  // Turns the camera: to a kept view (`view`, what a picture or a pick came with), or in on a point (`at`, mm, and
  // `half`, mm: how far to see to each side) from where it looks now.
  async function look(to) {
    const v = viewer();
    const cam = v.getCamera().clone();
    const view = to.view;
    if (view?.view?.length === 16) {
      const m = view.view;
      const eye = [0, 1, 2].map((r) => -(m[r * 4] * m[12] + m[r * 4 + 1] * m[13] + m[r * 4 + 2] * m[14]));
      cam.setViewPositionAndOrientation(new Float32Array(eye), new Float32Array([-m[2], -m[6], -m[10]]), new Float32Array([m[1], m[5], m[9]]));
      const half = view.projection?.[15] === 1 ? 1 / view.projection[5] : null;
      if (half && cam.isOrthographic()) spread(cam, half);
    }
    if (to.at) {
      const p = to.at.map((x) => x / 1000);
      const d = Array.from(cam.getDirection());
      const eye = Array.from(cam.getEye());
      const far = d.reduce((n, x, i) => n + (p[i] - eye[i]) * x, 0);
      const half = to.half ? to.half / 1000 : null;
      const back_ = cam.isOrthographic() || !half ? far : half / Math.tan((cam.getFieldOfView() || 0.6) / 2);
      cam.setViewPositionAndOrientation(new Float32Array(p.map((x, i) => x - d[i] * back_)), new Float32Array(d), new Float32Array(Array.from(cam.up)));
      if (half && cam.isOrthographic()) spread(cam, half);
    }
    v.getPrimaryViewController().animateToCustomView(cam, 400, null);
    return true;
  }
  function spread(cam, half) {
    const wide = half * ((cam.right - cam.left) / (cam.top - cam.bottom));
    cam.setExtentsByComponent(-wide, wide, -half, half);
  }

  // ── Solid systems ──
  // Other systems as real geometry round a Part Studio: Onshape's own "edit in context". It needs an assembly tab with
  // this Part Studio's part and the systems in it ("Systems around ..."). Onshape forgets a context no feature uses, so a
  // suppressed mate connector names one of the systems' parts: it draws nothing and can't fail. NOTES.md, "Solid systems".
  const AROUND = "Systems around";
  const LATE = "Onshape didn't bring the systems in. Try again.";
  let Docs = null;
  const openDoc = () => {
    Docs ??= inModules((text) => text.includes("static getOpenDocumentController("), (all) => all.find((x) => x?.getOpenDocumentController));
    const now = Docs?.getOpenDocumentController();
    if (!now) throw new Error("Onshape changed how its tabs work.");
    return now;
  };
  let Messages = null;
  function message(name, fields) {
    Messages ??= inModules((text) => text.includes('return"ui.GBTUiAddFeatureCall"'), (all) => new Map(all.flatMap((c) => tryOr(() => (c.prototype.getMessageName ? [[c.prototype.getMessageName(), c]] : []), []))));
    const Kind = Messages?.get(name);
    if (!Kind) throw new Error("Onshape changed how it keeps systems around.");
    return Object.assign(new Kind(), fields);
  }
  const contexts = () => tryOr(() => openDoc().activeElementController._activePartStudioDialogController.referenceListController);
  const until = async (fn, seconds) => {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 120))) {
      const x = tryOr(fn);
      if (x) return x;
    }
    throw new Error(LATE);
  };
  const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const newId = (first, n) => first + Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => LETTERS[x % LETTERS.length]).join("");
  // `part`: one of the systems' parts, by its path in the assembly tab.
  async function holdContext(eid, { path, partId }) {
    const list = contexts();
    const query = message("assembly.GBTMIndividualQueryWithOccurrence", { nodeId: newId("F", 14), path, deterministicIds: [partId] });
    const origin = message("bsedit.GBTMParameterQueryList", { nodeId: newId("M", 16), parameterId: "originQuery" });
    const type = message("bsedit.GBTMParameterEnum", { nodeId: newId("M", 16), parameterId: "originType", enumName: "OriginCreationType", value: "ON_ENTITY" });
    const feature = message("bsedit.GBTMFeature", { nodeId: newId("M", 16), featureId: `${newId("F", 14)}_0`, featureType: "mateConnector", name: AROUND, suppressed: true, parameters: [type, origin] });
    const entity = message("assembly.GBTIndividualInContextAssemblyEntity", { inContextAssemblyNodeId: list.getActiveContextId(), entityQuery: query, editingQueryListId: origin.nodeId });
    const add = message("diff.GBTTreeEditInsertion", { newNode: feature });
    list.partStudioElementModel.locationBeforeNode(add.location, list.partStudioElementModel.getRollbackBarNodeId());
    const into = message("tree.GBTInsertionLocation", { nodeId: origin.nodeId, childFieldIndex: origin.getClassId() * 4096 }); // its `queries`
    const said = await list.elementConnection.callAndPromise(
      message("ui.GBTUiAddFeatureCall", {
        elementId: eid,
        editDescription: AROUND,
        newFeature: message("diff.GBTTreeEditList", { edits: [add, message("diff.GBTTreeEditInsertion", { location: into, newNode: query })] }),
        rollbackState: 1,
        useInitialName: true,
        inContextEntitiesToAdd: message("ui.GBTUiExportInContextEntity", { elementId: eid, inContextEntities: [entity], editingFeatureId: feature.featureId, keepQueryOrder: true }),
      }),
    );
    if (said?.error) throw new Error(`Onshape: ${String(said.error).slice(0, 300)}`);
    await list.elementConnection.callAndPromise(message("ui.GBTUiCommit", { elementId: eid, featureNodeId: feature.nodeId, editDescription: AROUND }));
  }
  const contextsNow = () => (contexts()?.references.getModels() ?? []).filter((m) => m.id).map((m) => ({ id: m.id, eid: m.referenceElementId, tab: m.referenceName ?? "", on: contexts().getActiveContextId() === m.id }));
  const AROUND_DO = {
    read: () => contextsNow(),
    // `eid`: the assembly tab, `own`: this Part Studio's part in it. Onshape can only start it from that tab.
    start: async (p, { eid, own, hold }) => {
      try {
        service("StateService").goToElement(eid);
        const node = await until(() => place()?.eid === eid && openDoc().activeElementController._activeAssemblyDialogController.assemblyTreeController && openDoc().getActiveAssemblyModel().getAssemblyTreeNodeFromOccurrencePath([own]), 30);
        openDoc().activeElementController._activeAssemblyDialogController.assemblyTreeController.editInContext(node, undefined);
        await until(() => place()?.eid === p.eid && contexts()?.getActiveContextReferenceElementId() === eid, 40);
        await holdContext(p.eid, hold);
      } catch (e) {
        if (place()?.did === p.did && place()?.eid === eid) {
          service("StateService").goToElement(p.eid);
          await until(() => place()?.eid === p.eid && contexts(), 15).catch(() => {});
        }
        throw e;
      }
      return until(() => contextsNow().some((c) => c.eid === eid) && contextsNow(), 10);
    },
    on: (p, { id }) => {
      contexts().selectEditInContext(contexts().references.getModelById(id));
      return true;
    },
    off: () => {
      contexts().selectEditInContext(contexts().references.getModels().find((m) => !m.id));
      return true;
    },
    update: (p, { id }) => {
      contexts().updateAssemblyReferences(null, [contexts().references.getModelById(id)]);
      return true;
    },
    // Our tab only, by its name; with its context, if it got as far as having one.
    remove: async (p, { eid }) => {
      const tab = (await get(`/documents/d/${p.did}/w/${p.wvmid}/elements?elementId=${eid}&withThumbnails=false`)).find((e) => e.id === eid);
      if (tab && (tab.elementType !== "ASSEMBLY" || !tab.name.startsWith(AROUND))) throw new Error("That tab isn't one of OrbitParts'.");
      const kept = (contexts()?.references.getModels() ?? []).filter((m) => m.referenceElementId === eid && m.id);
      if (kept.length) {
        contexts().deleteAssemblyContexts(kept);
        await until(() => !contextsNow().some((c) => c.eid === eid), 15);
      }
      if (tab) await send("DELETE", `/elements/d/${p.did}/w/${p.wvmid}/e/${eid}`);
      return true;
    },
    // How strongly they're drawn, 0 to 1, on this screen only.
    strength: (p, { value }) => {
      const drawnBy = viewer().getIsolatedOccurrenceManager();
      drawnBy.setContextOpacityMultiplier(value * (drawnBy.isContextTranslucent() ? 100 : drawnBy.getContextSliderConfig().sliderMax));
      viewer().draw();
      return true;
    },
  };
  function around(p, { do: what, ...more }) {
    if (p.kind !== "partstudio" || p.wvm !== "w" || !Object.hasOwn(AROUND_DO, what)) throw new Error("Open a Part Studio for this.");
    return AROUND_DO[what](p, more);
  }

  // The only things the site may ask Onshape for.
  const ASK = {
    parts: async (p) => (await get(`/parts/${pathOf(p)}`)).filter((x) => x.bodyType === "solid" || x.bodyType === "composite").map((x) => ({ partId: x.partId, name: x.name })),
    body: (p, { partId }) => get(`/partstudios/${pathOf(p)}/bodydetails?partIds=${encodeURIComponent(partId)}`),
    call: (p, { method, path, data }) => {
      if (!mayCall(method, path, p)) throw new Error("The extension doesn't do that.");
      return send(method, path, data);
    },
    picture: () => picture(),
    select: (p, { items, add }) => select(items, p, add),
    look: (p, { to }) => look(to),
    around,
    // Every copy in the open assembly where it is now: row-major, metres, as the API gives them.
    copies: async (p, { fresh }) => {
      await readAssembly(p, fresh);
      bind();
      return asm.copies.map((c) => ({ key: c.key, name: c.name, path: c.path, from: c.from, t: columns(placeOfCopy(c)) }));
    },
  };

  // What each part of the extension needs from Onshape, for finding what broke after an Onshape update.
  const checks = () => ({
    place: !!place(),
    selection: Array.isArray(tryOr(selections)),
    camera: tryOr(() => viewer().getCamera().viewMatrix.length === 16, false),
    copies: tryOr(() => drawn().length > 0, false),
    tree: !!document.querySelector(".os-list-item[data-id]"),
    bound: asm.copies.length ? `${asm.copies.filter((c) => c.drawn).length} of ${asm.copies.length}` : null,
  });

  let lastPlace = "";
  let lastSelection = "";
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.tag !== TAG || e.data.from !== "ui") return;
    const { type, data } = e.data;
    if (type === "hello") lastPlace = lastSelection = "";
    if (type === "marks") {
      marksOf[data.who] = data.who === "window" && !data.marks.length ? null : data.marks;
      setMarks(marksOf.window ?? marksOf.strip);
    }
    if (type === "pins") pins = data.pins; // both pages' already
    if (type === "draw") setLayer(`${data.who} ${data.layer}`, data);
    // One of our pages is gone: so is what it drew.
    if (type === "gone") {
      for (const name of layers.keys()) if (name.startsWith(`${data.who} `)) setLayer(name, {});
      marksOf[data.who] = data.who === "window" ? null : [];
      setMarks(marksOf.window ?? marksOf.strip);
    }
    if (type === "ask") {
      const { who, n, what, ...more } = data;
      const here = place();
      const done = (x) => post("answer", { who, n, ...x });
      if (!here || !Object.hasOwn(ASK, what)) return done({ error: here ? "The extension on this computer is too old for that." : "Open a document first." });
      Promise.resolve()
        .then(() => ASK[what](here, more))
        .then(
          (answer) => done({ data: answer }),
          (err) => done({ error: err.message }),
        );
    }
  });

  const isDark = () => document.body.dataset.osTheme === "dark";
  function watch() {
    const p = place();
    if (p?.kind === "assembly" && asm.of !== pathOf(p)) void readAssembly(p);
    const studios = !p ? [] : p.kind === "partstudio" ? [`${p.did}:${p.eid}`] : asm.of === pathOf(p) ? [...new Set([...asm.instances.values()].map((i) => i.key.slice(0, i.key.lastIndexOf(":"))))].sort() : [];
    const now = JSON.stringify({ place: p && { ...p, studios }, dark: isDark() });
    if (now !== lastPlace) {
      lastPlace = now;
      lastSelection = "";
      post("place", JSON.parse(now));
    }
    if (!p || p.kind === "other") return;
    dots(p);
    const items = tryOr(() => selections().slice(0, MOST).map((s, i) => describe(s, p, i < 20)), []);
    const picked = JSON.stringify({ items, measure: items.length === 1 ? measure() : "" });
    if (picked !== lastSelection) {
      lastSelection = picked;
      const view = tryOr(camera);
      post("selection", { ...JSON.parse(picked), items: items.map((i) => ({ ...i, view })) });
    }
  }

  let tries = 0;
  const wait = setInterval(() => {
    injector = tryOr(() => window.angular.element(document).injector());
    if (injector && tryOr(() => viewer().getCamera())) {
      clearInterval(wait);
      // For looking into it by hand from the console.
      window.__orbitOnshape = { place, checks, selections, describe: (s) => describe(s, place()), copies: drawn, transformOf, toScreen, call: (_, path) => get(path), service, viewer, asm: () => asm, ask: (what, more = {}) => ASK[what](place(), more), layer: setLayer };
      setInterval(() => tryOr(watch), 200);
      draw();
    } else if (++tries > 2400) clearInterval(wait); // ten minutes: a page with no model (the documents list)
  }, 250);
})();
