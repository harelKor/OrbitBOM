// What the member sees on top of Onshape. Lives beside the page, not in it (an isolated script), in
// its own shadow root so neither side's styles touch the other.
(() => {
  const TAG = "orbitparts";
  const SITE = "https://orbitparts.duckdns.org";
  const tell = (type, data) => window.postMessage({ tag: TAG, from: "ui", type, data }, location.origin);

  const host = document.createElement("div");
  host.id = "orbitparts-extension";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; font-family: system-ui, sans-serif; }
      button { font-size: 13px; font-weight: 600; border: 0; border-radius: 8px; padding: 6px 12px; cursor: pointer; background: #1d4ed8; color: #fff; }
      button.quiet { background: #e5e7eb; color: #111827; }
      #open { position: fixed; right: 16px; bottom: 52px; z-index: 2000; box-shadow: 0 2px 10px #0005; }
      #card { position: fixed; z-index: 2001; width: 260px; background: #fff; color: #111827; border: 1px solid #d1d5db; border-radius: 10px; box-shadow: 0 6px 24px #0003; padding: 10px 12px; font-size: 13px; }
      #card b { display: block; font-size: 14px; }
      #card p { margin: 2px 0 8px; color: #4b5563; overflow-wrap: anywhere; }
      #window { position: fixed; right: 16px; top: 64px; bottom: 96px; width: 420px; min-width: 300px; max-width: calc(100vw - 80px); z-index: 2002; background: #fff; border: 1px solid #1d4ed8; border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 8px 30px #0004; resize: horizontal; direction: ltr; }
      #window header { display: flex; align-items: center; justify-content: space-between; padding: 6px 8px 6px 12px; background: #1d4ed8; color: #fff; font-size: 13px; font-weight: 600; }
      #window iframe { flex: 1; width: 100%; border: 0; }
      .pin { position: fixed; z-index: 1999; transform: translate(-50%, calc(-100% - 8px)); background: #1d4ed8; color: #fff; padding: 4px 10px; border-radius: 12px; font-size: 13px; font-weight: 600; white-space: nowrap; max-width: 260px; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
      [hidden] { display: none !important; }
    </style>
    <button id="open">OrbitParts</button>
    <div id="card" hidden><b></b><p></p><button id="note">Pin a note here</button></div>
    <div id="window" hidden><header><span>OrbitParts</span><button class="quiet" id="close">Close</button></header></div>
    <div id="pins"></div>`;
  document.documentElement.append(host);
  const $ = (id) => root.getElementById(id);

  let place = null;
  let mouse = [0, 0];
  window.addEventListener("pointerdown", (e) => (mouse = [e.clientX, e.clientY]), true);

  // The panel OrbitParts already has, opened for this tab. Made from here and not from the page's
  // script, so Onshape's rules for its own frames don't apply to it.
  function showPanel() {
    const box = $("window");
    box.querySelector("iframe")?.remove();
    if (box.hidden || !place) return;
    const frame = document.createElement("iframe");
    frame.allow = "clipboard-write; fullscreen";
    const query = new URLSearchParams({ server: place.server, documentId: place.did, workspaceOrVersion: place.wvm === "v" ? "v" : "w", workspaceOrVersionId: place.wvmid, elementId: place.eid, ...(place.kind === "partstudio" ? { kind: "partstudio" } : {}) });
    frame.src = `${SITE}/onshape/panel?${query}`;
    box.append(frame);
  }
  $("open").onclick = () => {
    $("window").hidden = !$("window").hidden;
    showPanel();
  };
  $("close").onclick = () => {
    $("window").hidden = true;
    showPanel();
  };
  $("note").onclick = () => tell("pin", "Note");

  const KIND = { face: "Face", edge: "Edge", vertex: "Corner", part: "Part", mate: "Mate", other: "Selection" };
  function showCard(items) {
    const card = $("card");
    card.hidden = items.length !== 1 || items[0].kind === "other";
    if (card.hidden) return;
    const s = items[0];
    card.querySelector("b").textContent = s.name || s.partId || KIND[s.kind];
    card.querySelector("p").textContent = `${KIND[s.kind]}${s.shape ? `, ${s.shape}` : ""} · ${s.partId ?? "no part"}${s.occurrence ? ` · copy ${s.occurrence.join("/")}` : ""}`;
    card.style.left = `${Math.min(mouse[0] + 16, innerWidth - 276)}px`;
    card.style.top = `${Math.min(mouse[1] + 16, innerHeight - 130)}px`;
  }

  const shown = new Map();
  function showPins(pins) {
    for (const p of pins) {
      let el = shown.get(p.id);
      if (!el) {
        el = document.createElement("div");
        el.className = "pin";
        el.textContent = p.text;
        el.title = "Press to remove";
        el.onclick = () => {
          tell("unpin", p.id);
          el.remove();
          shown.delete(p.id);
        };
        $("pins").append(el);
        shown.set(p.id, el);
      }
      el.hidden = !p.at;
      if (p.at) {
        el.style.left = `${p.at[0]}px`;
        el.style.top = `${p.at[1]}px`;
      }
    }
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.tag !== TAG || e.data.from !== "onshape") return;
    const { type, data } = e.data;
    if (type === "place") {
      place = data;
      showPanel();
    }
    if (type === "selection") showCard(data);
    if (type === "pins") showPins(data);
    if (type === "checks") {
      const off = Object.entries(data).filter(([, ok]) => !ok).map(([name]) => name);
      $("open").textContent = off.length ? `OrbitParts (off: ${off.join(", ")})` : "OrbitParts";
    }
  });
  tell("hello");
  // Shows the extension's own part can reach OrbitParts, which Onshape's page can't.
  chrome.runtime.sendMessage({ type: "ready" }, (r) => (host.dataset.site = JSON.stringify(r ?? { error: chrome.runtime.lastError?.message })));
})();
