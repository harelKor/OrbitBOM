// What the recorder adds to every page it records (an init script, so it is back after every
// full navigation): a visible cursor (PC: an arrow that follows the real mouse and ripples on
// mousedown; phone: a finger dot the recorder glides and that ripples on touch), and CSS that hides
// Next's dev indicator, error toasts and scrollbars. It lives in a shadow root on <html>, outside
// React's tree, so client navigations and hydration leave it alone. Captions and zoom aren't drawn
// here: the encoder adds them (encode.ts), so a zoom never cuts a caption off.

export type OverlayKind = "pc" | "phone";

// Runs in the page (stringified by Playwright): keep it self-contained.
export function overlayScript(kind: OverlayKind) {
  const w = window as unknown as { __tut?: unknown };
  if (w.__tut) return;
  const css = document.createElement("style");
  css.textContent = `
    nextjs-portal, [data-nextjs-toast], [data-nextjs-dev-tools-button], #__next-build-watcher { display: none !important; }
    * { scrollbar-width: none !important; }
    *::-webkit-scrollbar { display: none !important; }
    html { caret-color: auto; }
  `;
  let host: HTMLDivElement | null = null;
  let cursor: HTMLDivElement | null = null;
  let pos = { x: -100, y: -100 };
  let visible = kind === "pc";

  const mount = () => {
    if (host?.isConnected) return;
    if (!document.documentElement) return;
    if (!css.isConnected) (document.head ?? document.documentElement).appendChild(css);
    host = document.createElement("div");
    host.setAttribute("data-tutorial-overlay", "");
    // A popover, so it can sit in the top layer: a modal <dialog> is drawn above any z-index.
    host.style.cssText = "position:fixed;inset:0;width:auto;height:auto;max-width:none;max-height:none;margin:0;padding:0;border:0;background:transparent;overflow:visible;pointer-events:none;z-index:2147483647;contain:strict;";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        .c { position:absolute; left:0; top:0; will-change:transform; transition: opacity .25s; }
        .arrow { width:26px; height:26px; filter: drop-shadow(0 1px 2px rgba(0,0,0,.45)); }
        .dot { width:38px; height:38px; margin:-19px 0 0 -19px; border-radius:50%; background:rgba(30,41,59,.35); border:2px solid rgba(255,255,255,.9); box-shadow:0 1px 6px rgba(0,0,0,.35); }
        .r { position:absolute; width:16px; height:16px; margin:-8px 0 0 -8px; border-radius:50%; border:3px solid #38bdf8; background:rgba(56,189,248,.25); animation: rip .55s ease-out forwards; }
        @keyframes rip { from { transform: scale(.6); opacity: 1 } to { transform: scale(3.4); opacity: 0 } }
      </style>
      <div class="c"></div><div class="t" style="position:absolute;left:0;top:0;width:2px;height:2px;background:#000;opacity:.01"></div>`;
    cursor = root.querySelector(".c") as HTMLDivElement;
    cursor.innerHTML =
      kind === "pc"
        ? `<svg class="arrow" viewBox="0 0 24 24"><path d="M3 2 L3 19 L7.6 14.9 L10.6 21.6 L13.4 20.4 L10.4 13.8 L16.6 13.6 Z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>`
        : `<div class="dot"></div>`;
    document.documentElement.appendChild(host);
    raise();
    place(pos.x, pos.y);
    cursor.style.opacity = visible ? "1" : "0";
  };
  // Into the top layer again, above whatever modal window opened since.
  const raise = () => {
    const h = host as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!h?.showPopover) return;
    try {
      if (!h.popover) h.popover = "manual";
      if (h.matches(":popover-open")) h.hidePopover!();
      h.showPopover();
    } catch {
      // not in the document yet
    }
  };
  const place = (x: number, y: number) => {
    pos = { x, y };
    if (cursor) cursor.style.transform = `translate(${x}px, ${y}px)`;
  };
  const ripple = (x: number, y: number) => {
    const root = host?.shadowRoot;
    if (!root) return;
    const r = document.createElement("div");
    r.className = "r";
    r.style.left = `${x}px`;
    r.style.top = `${y}px`;
    root.appendChild(r);
    setTimeout(() => r.remove(), 700);
  };
  const show = (on: boolean) => {
    visible = on;
    if (cursor) cursor.style.opacity = on ? "1" : "0";
  };
  // The finger glides on its own (no mouse on a phone); resolves when it got there.
  const glide = (x: number, y: number, ms: number) =>
    new Promise<void>((done) => {
      mount();
      show(true);
      const from = { ...pos };
      const start = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - start) / ms);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        place(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
        if (k < 1) requestAnimationFrame(step);
        else done();
      };
      requestAnimationFrame(step);
    });

  if (kind === "pc") {
    addEventListener("mousemove", (e) => place(e.clientX, e.clientY), true);
    addEventListener("mousedown", (e) => ripple(e.clientX, e.clientY), true);
  } else {
    addEventListener("touchstart", (e) => {
      const t = e.touches[0];
      if (!t) return;
      show(true);
      place(t.clientX, t.clientY);
      ripple(t.clientX, t.clientY);
    }, true);
    addEventListener("touchmove", (e) => {
      const t = e.touches[0];
      if (t) place(t.clientX, t.clientY);
    }, true);
  }
  // An invisible change, so the recorder can wait for a frame drawn after it (the screen caught up).
  let ticks = 0;
  const tick = () => {
    mount();
    const el = host?.shadowRoot?.querySelector(".t") as HTMLDivElement | null;
    if (el) el.style.opacity = ++ticks % 2 ? ".02" : ".01";
  };
  w.__tut = { place, glide, ripple, show, tick, pos: () => pos };
  // Keep it mounted: React may replace <head>/<body> children while it hydrates.
  let dialogs = 0;
  const keep = () => {
    mount();
    const open = document.querySelectorAll("dialog[open]").length;
    if (open !== dialogs) {
      dialogs = open;
      raise();
    }
    requestAnimationFrame(keep);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", keep, { once: true });
  else keep();
}
