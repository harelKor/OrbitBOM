// Runs inside Onshape's own page. The only file that knows Onshape's inside names: when Onshape
// changes them, this is what to fix. It reads; the few things that change the document are in
// `write`, and run only when something outside calls them after a press.
// It talks to ui.js with window messages and never holds a key or a token: the page can read them.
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

  // What's open, from the address: document, workspace / version, and the tab.
  function place() {
    const m = location.pathname.match(/^\/documents\/(\w+)\/(w|v|m)\/(\w+)\/e\/(\w+)/);
    if (!m) return null;
    const kind = tryOr(() => shortcuts().getIsInAssembly(), false) ? "assembly" : tryOr(() => shortcuts().getIsInPartStudio(), false) ? "partstudio" : "other";
    return { server: location.origin, did: m[1], wvm: m[2], wvmid: m[3], eid: m[4], kind, canEdit: tryOr(() => shortcuts().getIsDocumentHasEditPermission(), false) };
  }

  const currentSelections = () => service("SelectionService").constructor.getCurrentSelections() ?? [];
  const pathOf = (occurrence) => tryOr(() => (Array.isArray(occurrence) ? occurrence : (occurrence.path ?? occurrence.getPath?.() ?? String(occurrence.toString()).split("."))), null);

  function describe(s) {
    const is = (name) => tryOr(() => s[name](), false);
    const kind = is("isFace") ? "face" : is("isEdge") ? "edge" : is("isVertex") ? "vertex" : is("isBody") ? "part" : is("isMate") ? "mate" : "other";
    const shape = is("isPlanarFace") ? "plane" : is("isCylinder") ? "cylinder" : is("isCircle") ? "circle" : is("isLine") ? "line" : null;
    return {
      kind,
      shape,
      id: tryOr(() => s.getIdString()),
      partId: tryOr(() => s.getPartId()),
      bodyId: tryOr(() => s.getBodyId()),
      name: tryOr(() => s.getName?.() ?? s.name),
      occurrence: s.occurrence ? pathOf(s.occurrence) : null,
      featureType: tryOr(() => s.getFeatureType()),
    };
  }

  // A drawn copy of a part: its place in the model (column-major 4x4, metres).
  function copies() {
    const all = viewer().getBodyManager().occurrences;
    return all instanceof Map ? [...all.entries()] : Object.entries(all);
  }
  function copyOf(selection) {
    const bodyId = tryOr(() => selection.getBodyId());
    const occurrence = tryOr(() => selection.getOccurrence());
    const key = occurrence ? tryOr(() => occurrence.toString()) : null;
    const same = copies().filter(([k]) => k.endsWith(`.${bodyId}`));
    return same.length < 2 ? same[0]?.[1] : (same.find(([, c]) => key && String(tryOr(() => c.getOccurrenceId(), "")).includes(key))?.[1] ?? same[0][1]);
  }
  const transformOf = (copy) => tryOr(() => Array.from(copy.getOccurrenceData().getTransform()), null);
  const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const times = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
  // The opposite of a turn and a move.
  const back = (m, p) => {
    const d = [p[0] - m[12], p[1] - m[13], p[2] - m[14]];
    return [0, 1, 2].map((c) => m[c * 4] * d[0] + m[c * 4 + 1] * d[1] + m[c * 4 + 2] * d[2]);
  };

  // A point of the model (metres) as a place on the screen, or null when it's out of view.
  function toScreen(point) {
    const camera = viewer().getCamera();
    const box = document.getElementById("canvas").getBoundingClientRect();
    const full = (m, u) => [0, 1, 2, 3].map((r) => m[r] * u[0] + m[4 + r] * u[1] + m[8 + r] * u[2] + m[12 + r] * u[3]);
    const c = full(camera.projectionMatrix, full(camera.viewMatrix, [...point, 1]));
    if (c[3] <= 0) return null;
    const x = c[0] / c[3];
    const y = c[1] / c[3];
    if (Math.abs(x) > 1 || Math.abs(y) > 1) return null;
    return [box.left + ((x + 1) / 2) * box.width, box.top + ((1 - y) / 2) * box.height];
  }

  // Pins: kept in the part's own frame, so they move with the part.
  const pins = new Map();
  let pinCount = 0;
  function pin(text) {
    const s = currentSelections()[0];
    if (!s) return null;
    const point = tryOr(() => Array.from(viewer().retrieveSelectionPosition(s)));
    if (!point) return null;
    const copy = copyOf(s);
    const id = `p${++pinCount}`;
    pins.set(id, { text, copy, local: back(transformOf(copy) ?? IDENTITY, point), on: describe(s), eid: place()?.eid });
    return id;
  }
  const pinWorld = (p) => times(transformOf(p.copy) ?? IDENTITY, p.local);

  const post = (type, data) => window.postMessage({ tag: TAG, from: "onshape", type, data }, location.origin);

  // Onshape's own requests, as the signed-in person ($http adds the page's safety token).
  async function call(method, path, body) {
    const res = await service("$http")({ method, url: `/api/v14${path}`, data: body }).catch((e) => ({ status: e.status, data: e.data, failed: true }));
    if (res.failed) throw new Error(`Onshape ${method} ${path.split("?")[0]}: ${res.status} ${JSON.stringify(res.data)?.slice(0, 300)}`);
    return res.data;
  }
  const undo = () => shortcuts().handleUndoChange();

  // What each part of the extension needs from Onshape. False = that part switches itself off.
  function checks() {
    return {
      place: !!place(),
      selection: Array.isArray(tryOr(currentSelections)),
      camera: tryOr(() => viewer().getCamera().viewMatrix.length === 16, false),
      copies: tryOr(() => copies().length > 0, false),
      tree: !!document.querySelector(".os-list-item[data-id]"),
      tools: tryOr(() => typeof service("ElementToolbarService").executeCommand === "function", false),
      undo: tryOr(() => typeof shortcuts().handleUndoChange === "function", false),
    };
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.tag !== TAG || e.data.from !== "ui") return;
    const { type, data } = e.data;
    if (type === "pin") tryOr(() => pin(String(data).slice(0, 200)));
    if (type === "unpin") pins.delete(data);
    if (type === "hello") lastPlace = lastSelection = "";
  });

  let lastPlace = "";
  let lastSelection = "";
  function look() {
    const here = JSON.stringify(place());
    if (here !== lastPlace) {
      lastPlace = here;
      lastSelection = "";
      post("place", JSON.parse(here));
      post("checks", checks());
    }
    const now = JSON.stringify(tryOr(() => currentSelections().slice(0, 50).map(describe), []));
    if (now !== lastSelection) {
      lastSelection = now;
      post("selection", JSON.parse(now));
    }
  }
  function draw() {
    if (pins.size) {
      const eid = place()?.eid;
      post("pins", [...pins].map(([id, p]) => ({ id, text: p.text, at: p.eid === eid ? tryOr(() => toScreen(pinWorld(p))) : null })));
    }
    requestAnimationFrame(draw);
  }

  let tries = 0;
  const wait = setInterval(() => {
    injector = tryOr(() => window.angular.element(document).injector());
    if (injector && tryOr(() => viewer().getCamera())) {
      clearInterval(wait);
      // For the proof only: the tests call these by hand.
      window.__orbitOnshape = { place, checks, describe, selections: currentSelections, copies, copyOf, transformOf, toScreen, pin, pins, pinWorld, call, undo, service, viewer };
      setInterval(() => tryOr(look), 200);
      draw();
    } else if (++tries > 240) {
      clearInterval(wait);
      post("checks", { page: false });
    }
  }, 250);
})();
