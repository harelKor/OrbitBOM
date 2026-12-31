"use client";

// A short burst of confetti when something is finished: a system at 100%, a batch all made
// (Harel, 2026-12-31). Under a second and a half, drawn with the Web Animations API, nothing to
// load; never with "reduce motion" on, and never twice at once.
const COLOURS = ["#0000cc", "#1e40ff", "#10b981", "#f59e0b", "#f43f5e", "#38bdf8"];
let busy = false;

export function celebrate(from?: { x: number; y: number }) {
  if (typeof window === "undefined" || busy) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  busy = true;
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483000;overflow:hidden";
  document.body.appendChild(layer);
  const x0 = from?.x ?? window.innerWidth / 2;
  const y0 = from?.y ?? window.innerHeight * 0.35;
  const pieces = window.innerWidth < 640 ? 28 : 44;
  for (let i = 0; i < pieces; i++) {
    const p = document.createElement("span");
    const w = 6 + Math.random() * 5;
    p.style.cssText = `position:absolute;left:${x0}px;top:${y0}px;width:${w}px;height:${w * 0.45}px;border-radius:2px;background:${COLOURS[i % COLOURS.length]}`;
    layer.appendChild(p);
    const angle = Math.random() * Math.PI * 2;
    const speed = 120 + Math.random() * 220;
    const dx = Math.cos(angle) * speed;
    const dy = Math.sin(angle) * speed - 140;
    p.animate(
      [
        { transform: "translate(0,0) rotate(0deg)", opacity: 1 },
        { transform: `translate(${dx}px,${dy}px) rotate(${Math.random() * 540}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx * 1.15}px,${dy + 320}px) rotate(${Math.random() * 900}deg)`, opacity: 0 },
      ],
      { duration: 1100 + Math.random() * 400, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
    );
  }
  window.setTimeout(() => {
    layer.remove();
    busy = false;
  }, 1600);
}
