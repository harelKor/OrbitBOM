// Runs inside Onshape's own page. The only file that knows Onshape's inside names: when Onshape changes them, this
// is what to fix (how each was found: NOTES.md). It only reads, and holds no key: the page can see all of it.
// It talks to ui.js with window messages.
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
  async function get(path) {
    const res = await service("$http")({ method: "GET", url: `/api/v14${path}` }).catch((e) => ({ failed: true, status: e.status }));
    if (res.failed) throw new Error(`Onshape answered ${res.status || "nothing"}.`);
    return res.data;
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
  let reading = false;
  const AGAIN_MS = 4000;
  async function readAssembly(p) {
    const of = pathOf(p);
    if (reading || (asm.of === of && Date.now() - asm.at < AGAIN_MS)) return;
    reading = true;
    try {
      const d = await get(`/assemblies/${of}`);
      const instances = new Map();
      for (const i of [d.rootAssembly, ...(d.subAssemblies ?? [])].flatMap((a) => a.instances ?? [])) if (i.type === "Part" && i.partId) instances.set(i.id, { key: `${i.documentId}:${i.elementId}:${i.partId}`, partId: i.partId, name: i.name });
      const places = (d.rootAssembly.occurrences ?? []).flatMap((o) => {
        const i = instances.get(o.path.at(-1));
        return i ? [{ ...i, t: o.transform, drawn: null }] : [];
      });
      asm = { of, instances, copies: places, at: Date.now() };
      bound = -1;
    } catch {
      asm = { ...(asm.of === of ? asm : NONE), of, at: Date.now() };
    }
    reading = false;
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
    return asm.copies.filter((c) => c.key === key).map((c) => (c.drawn && transformOf(c.drawn)) || columns(c.t));
  }

  const selections = () => service("SelectionService").constructor.getCurrentSelections() ?? [];
  const mm = (p) => p && p.map((x) => x * 1000);
  function camera() {
    const c = viewer().getCamera();
    const box = document.getElementById("canvas").getBoundingClientRect();
    return { view: Array.from(c.viewMatrix), projection: Array.from(c.projectionMatrix), aspect: box.width / box.height };
  }

  function describe(s, here) {
    const is = (name) => tryOr(() => s[name](), false);
    const kind = is("isFace") ? "face" : is("isEdge") ? "edge" : is("isVertex") ? "vertex" : is("isBody") ? "part" : "other";
    const shape = is("isCylinder") ? "cylinder" : is("isCircle") ? "circle" : is("isPlanarFace") ? "plane" : is("isLine") ? "line" : null;
    const partId = tryOr(() => s.getPartId()) || null;
    const path = tryOr(() => (Array.isArray(s.occurrence) ? s.occurrence : (s.occurrence.path ?? s.occurrence.getPath?.())));
    const point = partId ? tryOr(() => Array.from(viewer().retrieveSelectionPosition(s)).slice(0, 3)) : null;
    let key = null;
    let name = tryOr(() => s.getName?.() ?? s.name) || null;
    let local = null;
    if (here.kind === "partstudio" && partId) {
      key = `${here.did}:${here.eid}:${partId}`;
      local = point;
    } else if (here.kind === "assembly" && path?.length) {
      const i = asm.instances.get(path.at(-1));
      if (i) {
        key = i.key;
        name = i.name;
        // Its own frame: the copy it was picked on is the one the point lies nearest to, when there are several.
        const at = point && placesOf(key, here);
        if (at?.length === 1) local = back(at[0], point);
      } else if (partId) void readAssembly(here).then(() => (lastSelection = ""));
    }
    return { kind, shape, key, name, world: mm(point), local: mm(local) };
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
    const copy = here.kind === "partstudio" && p.key ? drawn().find(([k]) => partOf(k) === p.key.split(":")[2])?.[1] : null;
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

  // The only things the site may ask Onshape for, all of the open tab.
  const ASK = {
    parts: async (p) => (await get(`/parts/${pathOf(p)}`)).filter((x) => x.bodyType === "solid" || x.bodyType === "composite").map((x) => ({ partId: x.partId, name: x.name })),
    body: (p, partId) => get(`/partstudios/${pathOf(p)}/bodydetails?partIds=${encodeURIComponent(partId)}`),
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
    if (type === "marks") setMarks(data);
    if (type === "pins") pins = data;
    if (type === "ask") {
      const { n, what, partId } = data;
      const here = place();
      if (!here || !Object.hasOwn(ASK, what)) return;
      ASK[what](here, partId).then(
        (answer) => post("answer", { n, data: answer }),
        (err) => post("answer", { n, error: err.message }),
      );
    }
  });

  const isDark = () => document.body.dataset.osTheme === "dark";
  function look() {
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
    const items = tryOr(() => selections().slice(0, 20).map((s) => describe(s, p)), []);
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
      window.__orbitOnshape = { place, checks, selections, describe: (s) => describe(s, place()), copies: drawn, transformOf, toScreen, call: (_, path) => get(path), service, viewer, asm: () => asm };
      setInterval(() => tryOr(look), 200);
      draw();
    } else if (++tries > 2400) clearInterval(wait); // ten minutes: a page with no model (the documents list)
  }, 250);
})();
