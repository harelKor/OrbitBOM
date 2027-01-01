// What the member sees on top of Onshape: the strip and the window, two frames of OrbitParts' own pages, and the
// pins. It lives beside the page, not in it, so Onshape's rules for its own frames don't apply to ours. Everything
// written is in the frames (src/app/onshape/panel/live): a new word or button there needs no new extension.
(() => {
  const TAG = "orbitparts";
  const SITE = new URL(chrome.runtime.getManifest().homepage_url).origin;
  const BRIDGE = 2; // src/lib/panel/bridge.ts: what this copy can do
  const tell = (type, data, move = []) => window.postMessage({ tag: TAG, from: "ui", type, data }, location.origin, move);

  const host = document.createElement("div");
  host.id = "orbitparts-extension";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; font-family: system-ui, sans-serif; }
      button { font-size: 13px; font-weight: 600; border: 0; border-radius: 6px; padding: 4px 10px; cursor: pointer; background: #ffffff26; color: #fff; }
      button:hover { background: #ffffff40; }
      iframe { border: 0; display: block; color-scheme: normal; }
      #strip, #open { position: fixed; right: var(--right, 44px); bottom: 58px; z-index: 2000; border-radius: 10px; box-shadow: 0 2px 14px #0004, 0 0 0 1px #00000026; }
      #strip { overflow: hidden; }
      #open { background: #0000cc; padding: 8px 14px; }
      /* See-through, not hidden: Chrome doesn't draw a hidden frame, and React starts a page on a drawn one. */
      .waiting { opacity: 0; pointer-events: none; }
      #window { position: fixed; right: 44px; top: 96px; bottom: 58px; width: 420px; min-width: 320px; max-width: calc(100vw - 80px); z-index: 2001; background: #fff; border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 8px 30px #0005, 0 0 0 1px #00000026; resize: horizontal; direction: rtl; }
      #window > * { direction: ltr; }
      header { display: flex; align-items: center; gap: 6px; padding: 6px 6px 6px 12px; background: #0000cc; color: #fff; font-size: 13px; font-weight: 600; }
      header span { flex: 1; }
      #window iframe { flex: 1; width: 100%; min-height: 0; background: #fff; }
      .pin { position: fixed; left: 0; top: 0; z-index: 1999; min-width: 28px; height: 26px; padding: 0 7px; border-radius: 13px 13px 13px 2px; color: #111; font-size: 12px; box-shadow: 0 1px 6px #0006, 0 0 0 1.5px #fff; will-change: transform; }
      .pin:hover { filter: brightness(1.1); }
      #region { position: fixed; z-index: 2002; cursor: crosshair; background: #00000040; overflow: hidden; touch-action: none; }
      #region div { position: absolute; border: 2px solid #fff; box-shadow: 0 0 0 9999px #00000040; pointer-events: none; }
      #region span { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); padding: 6px 14px; border-radius: 99px; background: #0000cc; color: #fff; font-size: 13px; font-weight: 600; pointer-events: none; }
      [hidden] { display: none !important; }
    </style>
    <div id="pins"></div>
    <div id="strip" class="waiting"></div>
    <button id="open" hidden>OrbitParts</button>
    <div id="window" hidden><header><span>OrbitParts</span><button id="here" hidden>Show this tab</button><button id="close" title="Close (Alt+O)">Close</button></header></div>`;
  document.documentElement.append(host);
  const $ = (id) => root.getElementById(id);

  let place = null;
  let latest = {}; // the last thing said of each kind, for a page that loads later
  let ready = false;

  // Our pages' private channels, which Onshape's own page can't listen to: the strip's and the window's. Each time a
  // page has loaded it says so, and gets a new one.
  const lines = { strip: null, window: null };
  const say = (type, data, who) => {
    for (const w of who ? [who] : ["strip", "window"]) lines[w]?.postMessage({ type, ...data });
  };
  const frameOf = (who) => root.querySelector(`#${who} iframe`);
  window.addEventListener("message", (e) => {
    if (e.origin !== SITE || e.data?.orbitparts !== "here") return;
    const who = ["strip", "window"].find((w) => frameOf(w)?.contentWindow === e.source);
    if (!who) return;
    if (who === "strip") ready = false;
    drop(who);
    const line = new MessageChannel();
    lines[who] = line.port1;
    line.port1.onmessage = (m) => heard(m.data, who);
    e.source.postMessage({ orbitparts: "hello", bridge: BRIDGE }, SITE, [line.port2]);
  });
  // A page is gone, and what it drew over the model with it.
  function drop(who) {
    lines[who]?.close();
    lines[who] = null;
    if (who === "window") setPins([], who);
    tell("gone", { who });
  }

  // The strip: made when a document first opens, and kept.
  function makeStrip() {
    const frame = document.createElement("iframe");
    frame.allow = "clipboard-write";
    frame.width = 340;
    frame.height = 40;
    frame.src = `${SITE}/onshape/panel/live`;
    $("strip").append(frame);
    // No strip (the site is down, or older than it): a plain button still opens the panel.
    setTimeout(() => show(), 12_000);
  }
  function show() {
    const tab = !!place && place.kind !== "other";
    $("strip").classList.toggle("waiting", !tab || !ready);
    $("open").hidden = ready || !place || performance.now() - started < 12_000;
    host.style.setProperty("--right", $("window").hidden ? "44px" : `${$("window").offsetWidth + 56}px`);
  }
  let started = Infinity;

  const limit = (x, most) => Math.min(Math.max(0, Number(x) || 0), most);
  let keys = [];
  function heard(m, who) {
    if (m.type === "ready") {
      if (who === "strip") ready = true;
      for (const [type, data] of Object.entries(latest)) say(type, data, who);
      show();
    }
    if (m.type === "size" && who === "strip") {
      const frame = frameOf("strip");
      frame.width = limit(m.w, innerWidth - 100);
      frame.height = limit(m.h, innerHeight - 160);
    }
    if (m.type === "wide" && who === "window") {
      $("window").style.width = `${Math.max(320, limit(m.w, innerWidth - 80))}px`;
      show();
    }
    if (m.type === "keys" && who === "strip") keys = m.keys;
    if (m.type === "marks") tell("marks", { who, marks: m.marks });
    if (m.type === "pins") setPins(m.pins, who);
    if (m.type === "draw") {
      const data = { who, layer: String(m.layer), eid: m.eid, items: m.items, shapes: m.shapes };
      tell("draw", data, [...new Set((m.shapes ?? []).flatMap((x) => [x.positions?.buffer, x.index?.buffer, x.edges?.buffer]).filter(Boolean))]);
    }
    if (m.type === "open") openWindow(m.path);
    if (m.type === "close") closeWindow();
    if (m.type === "again") say("again", {}, who === "strip" ? "window" : "strip");
    if (m.type === "ask") {
      if (m.what === "region") region().then((data) => say("answer", { n: m.n, data }, who));
      else {
        const { type: _, ...ask } = m;
        tell("ask", { ...ask, who });
      }
    }
  }

  // A rectangle dragged over the 3D view: parts of its width and height, or null when given up (Escape).
  let giveUp = null;
  function region() {
    giveUp?.();
    return new Promise((ok) => {
      const box = document.getElementById("canvas")?.getBoundingClientRect();
      if (!box) return ok(null);
      const over = document.createElement("div");
      over.id = "region";
      over.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
      const hint = document.createElement("span");
      hint.textContent = "Drag a rectangle. Enter = all of it, Esc = cancel";
      const mark = document.createElement("div");
      mark.hidden = true;
      over.append(hint, mark);
      let from = null;
      const end = (r) => {
        over.remove();
        window.removeEventListener("keydown", key, true);
        giveUp = null;
        ok(r);
      };
      giveUp = () => end(null);
      const key = (e) => {
        if (e.key !== "Escape" && e.key !== "Enter") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        end(e.key === "Enter" ? { x: 0, y: 0, w: 1, h: 1 } : null);
      };
      window.addEventListener("keydown", key, true);
      const at = (e) => [Math.min(Math.max(0, e.clientX - box.left), box.width), Math.min(Math.max(0, e.clientY - box.top), box.height)];
      const rect = (a, b) => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) });
      over.onpointerdown = (e) => {
        over.setPointerCapture(e.pointerId);
        from = at(e);
      };
      over.onpointermove = (e) => {
        if (!from) return;
        const r = rect(from, at(e));
        mark.hidden = false;
        over.style.background = "none";
        mark.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`;
      };
      over.onpointerup = (e) => {
        const r = from && rect(from, at(e));
        from = null;
        mark.hidden = true;
        over.style.background = "";
        if (r && r.w > 12 && r.h > 12) end({ x: r.x / box.width, y: r.y / box.height, w: r.w / box.width, h: r.h / box.height });
      };
      root.append(over);
      if (document.activeElement instanceof HTMLIFrameElement || document.activeElement === host) document.activeElement.blur();
      window.focus();
    });
  }

  // The window: the panel's pages. It never changes page by itself: an update may be running in it, or a comment
  // half written. After a change of tab its header offers the new one.
  const tabOf = (p) => (p ? `${p.did}/${p.wvmid}/${p.eid}` : "");
  let shownTab = "";
  const home = () => `/onshape/panel?${new URLSearchParams({ server: place.server, documentId: place.did, workspaceOrVersion: place.wvm === "v" ? "v" : "w", workspaceOrVersionId: place.wvmid, elementId: place.eid, ...(place.kind === "partstudio" ? { kind: "partstudio" } : {}) })}`;
  function openWindow(path) {
    if (!/^\/onshape\/panel(\?|\/)/.test(path)) return;
    frameOf("window")?.remove();
    drop("window");
    const frame = document.createElement("iframe");
    frame.allow = "clipboard-write; fullscreen";
    // Signed in, or a page of it done: the strip may know more now.
    frame.onload = () => say("again", {}, "strip");
    frame.src = SITE + path;
    $("window").append(frame);
    $("window").hidden = false;
    shownTab = tabOf(place);
    $("here").hidden = true;
    show();
  }
  function closeWindow() {
    $("window").hidden = true;
    setPins([], "window");
    tell("gone", { who: "window" });
    show();
    say("again", {}, "strip");
  }
  function toggle() {
    if (!$("window").hidden) return closeWindow();
    if (!place) return;
    if (!frameOf("window") || shownTab !== tabOf(place)) return openWindow(home());
    $("window").hidden = false;
    show();
    say("shown", {}, "window"); // it draws again what closing took off the model
  }
  $("open").onclick = toggle;
  $("close").onclick = closeWindow;
  $("here").onclick = () => openWindow(home());
  new ResizeObserver(show).observe($("window"));
  window.addEventListener(
    "keydown",
    (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.code !== "KeyO") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      toggle();
    },
    true,
  );

  // Keys the strip asked for (each with Alt, so none is Onshape's own or a letter being typed).
  window.addEventListener(
    "keydown",
    (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || !ready || !keys.includes(`${e.shiftKey ? "Shift+" : ""}${e.code}`)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      say("key", { key: `${e.shiftKey ? "Shift+" : ""}${e.code}` }, "strip");
    },
    true,
  );

  // The same key pressed while writing in one of our frames: its page passes it on.
  window.addEventListener("message", (e) => {
    if (e.origin !== SITE || e.data?.orbitparts !== "toggle") return;
    if ([...root.querySelectorAll("iframe")].some((f) => f.contentWindow === e.source)) toggle();
  });

  const shown = new Map();
  const pinsOf = { strip: [], window: [] };
  function setPins(its, who) {
    pinsOf[who] = its;
    const list = [...pinsOf.strip, ...pinsOf.window.map((p) => ({ ...p, id: `window ${p.id}` }))];
    const ids = new Set(list.map((p) => p.id));
    for (const [id, el] of shown) {
      if (ids.has(id)) continue;
      el.remove();
      shown.delete(id);
    }
    for (const p of list) {
      let el = shown.get(p.id);
      if (!el) {
        el = document.createElement("button");
        el.className = "pin";
        el.hidden = true;
        el.onclick = () => (p.id.startsWith("window ") ? say("pin", { id: p.id.slice(7) }, "window") : say("pin", { id: p.id }, "strip"));
        $("pins").append(el);
        shown.set(p.id, el);
      }
      el.textContent = String(p.text).slice(0, 24);
      el.style.background = p.color;
      el.style.color = p.ink ?? (p.id.startsWith("hole:") ? "#fff" : "#111");
    }
    // Onshape's page is told where they are, not what they say.
    tell("pins", { pins: list.map(({ id, key, world, local }) => ({ id, key, world, local })) });
  }

  // Pins on one spot stand side by side, in the order they came, so each can be read and pressed.
  const wide = new Map(); // a pin's width by its text, measured once
  function putPins(data) {
    const taken = [];
    for (const p of data) {
      const el = shown.get(p.id);
      if (!el) continue;
      el.hidden = !p.at;
      if (!p.at) continue;
      const text = el.textContent;
      if (!wide.has(text)) wide.set(text, el.offsetWidth);
      const w = wide.get(text) + 3;
      let [x, y] = p.at;
      for (let n = 0; n < 12; n++) {
        const hit = taken.find((t) => Math.abs(t.y - y) < 24 && x < t.x + t.w && t.x < x + w);
        if (!hit) break;
        x = hit.x + hit.w;
      }
      taken.push({ x, y, w });
      el.style.transform = `translate(${x}px, calc(${y}px - 100%))`;
    }
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.tag !== TAG || e.data.from !== "onshape") return;
    const { type, data } = e.data;
    if (type === "place") {
      place = data.place;
      latest = { place: data }; // what was picked in the other tab is over
      if (place && started === Infinity) {
        started = performance.now();
        makeStrip();
      }
      $("here").hidden = $("window").hidden || !place || place.kind === "other" || shownTab === tabOf(place);
      say("place", data);
      show();
    }
    if (type === "selection") {
      latest.selection = data;
      say("selection", data);
    }
    if (type === "answer") say("answer", data, data.who);
    if (type === "pins") putPins(data);
  });
  tell("hello");
})();
