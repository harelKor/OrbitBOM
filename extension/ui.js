// What the member sees on top of Onshape: the strip and the window, two frames of OrbitParts' own pages, and the
// pins. It lives beside the page, not in it, so Onshape's rules for its own frames don't apply to ours. Everything
// written is in the frames (src/app/onshape/panel/live): a new word or button there needs no new extension.
(() => {
  const TAG = "orbitparts";
  const SITE = new URL(chrome.runtime.getManifest().homepage_url).origin;
  const tell = (type, data) => window.postMessage({ tag: TAG, from: "ui", type, data }, location.origin);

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
      [hidden] { display: none !important; }
    </style>
    <div id="pins"></div>
    <div id="strip" class="waiting"></div>
    <button id="open" hidden>OrbitParts</button>
    <div id="window" hidden><header><span>OrbitParts</span><button id="here" hidden>Show this tab</button><button id="close" title="Close (Alt+O)">Close</button></header></div>`;
  document.documentElement.append(host);
  const $ = (id) => root.getElementById(id);

  let place = null;
  let latest = {}; // the last thing said of each kind, for a strip that loads later
  let port = null;
  let ready = false;
  const say = (type, data) => port?.postMessage({ type, ...data });

  // The strip: made when a document first opens, and kept. Each time its page has loaded it says so, and gets a
  // private channel, which Onshape's own page can't listen to.
  function makeStrip() {
    const frame = document.createElement("iframe");
    frame.allow = "clipboard-write";
    frame.width = 340;
    frame.height = 40;
    window.addEventListener("message", (e) => {
      if (e.source !== frame.contentWindow || e.origin !== SITE || e.data?.orbitparts !== "here") return;
      ready = false;
      port?.close();
      const line = new MessageChannel();
      port = line.port1;
      port.onmessage = (m) => heard(m.data);
      frame.contentWindow.postMessage({ orbitparts: "hello" }, SITE, [line.port2]);
    });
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

  function heard(m) {
    if (m.type === "ready") {
      ready = true;
      for (const [type, data] of Object.entries(latest)) say(type, data);
      show();
    }
    if (m.type === "size") {
      const frame = $("strip").firstElementChild;
      frame.width = Math.min(Math.max(0, m.w), 600);
      frame.height = Math.min(Math.max(0, m.h), innerHeight - 160);
    }
    if (m.type === "marks") tell("marks", m.marks);
    if (m.type === "pins") setPins(m.pins);
    if (m.type === "open") openWindow(m.path);
    if (m.type === "ask") tell("ask", { n: m.n, what: m.what, partId: m.partId });
  }

  // The window: the panel's pages. It never changes page by itself: an update may be running in it, or a comment
  // half written. After a change of tab its header offers the new one.
  const tabOf = (p) => (p ? `${p.did}/${p.wvmid}/${p.eid}` : "");
  let shownTab = "";
  const home = () => `/onshape/panel?${new URLSearchParams({ server: place.server, documentId: place.did, workspaceOrVersion: place.wvm === "v" ? "v" : "w", workspaceOrVersionId: place.wvmid, elementId: place.eid, ...(place.kind === "partstudio" ? { kind: "partstudio" } : {}) })}`;
  function openWindow(path) {
    if (!/^\/onshape\/panel(\?|\/)/.test(path)) return;
    $("window").querySelector("iframe")?.remove();
    const frame = document.createElement("iframe");
    frame.allow = "clipboard-write; fullscreen";
    // Signed in, or a page of it done: the strip may know more now.
    frame.onload = () => say("again");
    frame.src = SITE + path;
    $("window").append(frame);
    $("window").hidden = false;
    shownTab = tabOf(place);
    $("here").hidden = true;
    show();
  }
  function closeWindow() {
    $("window").hidden = true;
    show();
    say("again");
  }
  function toggle() {
    if (!$("window").hidden) return closeWindow();
    if (!place) return;
    if (!$("window").querySelector("iframe") || shownTab !== tabOf(place)) return openWindow(home());
    $("window").hidden = false;
    show();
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

  // The same key pressed while writing in one of our frames: its page passes it on.
  window.addEventListener("message", (e) => {
    if (e.origin !== SITE || e.data?.orbitparts !== "toggle") return;
    if ([...root.querySelectorAll("iframe")].some((f) => f.contentWindow === e.source)) toggle();
  });

  const shown = new Map();
  function setPins(list) {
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
        el.onclick = () => say("pin", { id: p.id });
        $("pins").append(el);
        shown.set(p.id, el);
      }
      el.textContent = String(p.text).slice(0, 8);
      el.style.background = p.color;
      el.style.color = p.id.startsWith("hole:") ? "#fff" : "#111";
    }
    // Onshape's page is told where they are, not what they say.
    tell("pins", list.map(({ id, key, world, local }) => ({ id, key, world, local })));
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
    if (type === "answer") say("answer", data);
    if (type === "pins")
      for (const p of data) {
        const el = shown.get(p.id);
        if (!el) continue;
        el.hidden = !p.at;
        if (p.at) el.style.transform = `translate(${p.at[0]}px, calc(${p.at[1]}px - 100%))`;
      }
  });
  tell("hello");
})();
