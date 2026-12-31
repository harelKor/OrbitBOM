// Comment tags in the 3D view (S6, plan/cad-3d-viewer.md; reshaped by Harel 2026-11-18,
// plan/cad-design-review.md): a speech bubble with its author's picture, its tail on the comment's
// point, the same size on screen at any zoom, drawn as buttons over the canvas and moved before
// each frame. A tap hands its id to the page, which opens the comment as a popup: `popupHost` is a
// box the page draws into, kept next to the tag with its tail on the point. The view never moves.
// Points are in assembly mm (Onshape's model frame), so they don't depend on how the scene is set up.
// Wave 4 (Harel, 2026-12-31): a tag whose point is behind the model is drawn faint (one ray per tag, once
// the view has stopped moving), and tags that would sit on each other become one bubble with "+N": a tap
// on it frames their points, or lists them when they're all at one spot.
import * as THREE from "three";
import { clusterPins } from "./pinClusters";
import type { Pick } from "./picking";
import type { Topo } from "./picking";
import type { Stage } from "./stage";
import type { PartMesh } from "./types";

// `color`: its comment's status colour (Harel, 2026-11-13); `avatar` / `initials`: its author.
export type Pin = { id: string; at: [number, number, number]; color: string; avatar?: string | null; initials: string; title: string };

export type PinTools = {
  // `onHover`: the tag under the mouse (null when it leaves), for the page to light its comment.
  pins: (list: Pin[], onTap: ((id: string) => void) | null, onHover?: (id: string | null) => void) => void;
  pinHot: (id: string | null) => void; // the comment under the mouse or open: its tag drawn larger
  popupHost: () => HTMLElement; // the page renders the open comment's popup in here
  popupFor: (id: string | null) => void; // which tag the popup belongs to (null: hidden)
  pickPoint: () => [number, number, number] | null; // the newest pick's point, in assembly mm
};

// The bubble; bigger on touch screens, to be hit with a finger (Harel, 2026-11-19).
const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
const W = coarse ? 38 : 30;
const H = coarse ? 36 : 28;
const TAIL = 8; // its tail, below its left side; the tip is the point

// Ghosted or "Make transparent" parts don't hide a tag behind them.
const isSeeThrough = (m: THREE.Material | THREE.Material[]) => (Array.isArray(m) ? m.every(isSeeThrough) : m.transparent && m.opacity < 0.9);

export function createPins(stage: Stage, meshes: PartMesh[], topo: Topo, newest: () => Pick | null, frame: (box: THREE.Box3) => void): { tools: PinTools; dispose: () => void } {
  const layer = document.createElement("div");
  layer.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:5";
  stage.el.appendChild(layer);
  const popup = document.createElement("div");
  popup.style.cssText = "position:absolute;left:0;top:0;pointer-events:auto;display:none;z-index:2";
  for (const ev of ["pointerdown", "mousedown", "touchstart", "contextmenu", "wheel"]) popup.addEventListener(ev, (e) => e.stopPropagation());
  layer.appendChild(popup);
  let list: Pin[] = [];
  let tap: ((id: string) => void) | null = null;
  let hoverCb: ((id: string | null) => void) | undefined;
  let hot: string | null = null;
  let open: string | null = null;
  const tags = new Map<string, HTMLButtonElement>();
  const p = new THREE.Vector3();
  // Behind the model: by pin id, worked out once the camera has been still a moment.
  const behind = new Set<string>();
  let lastLook = "";
  let lookTimer = 0;
  // The bubbles drawn: each lead's pins (itself first), from the last frame.
  let groups = new Map<string, string[]>();
  // The list a "+N" bubble opens when its comments are all at one spot.
  const menu = document.createElement("div");
  menu.style.cssText = "position:absolute;left:0;top:0;pointer-events:auto;display:none;z-index:3;max-width:16rem;max-height:14rem;overflow-y:auto;border-radius:8px;padding:4px;background:var(--color-surface,#1e2433);border:1px solid var(--color-line,#39414f);box-shadow:0 4px 14px rgb(0 0 0/.35)";
  menu.setAttribute("translate", "no");
  for (const ev of ["pointerdown", "mousedown", "touchstart", "contextmenu", "wheel"]) menu.addEventListener(ev, (e) => e.stopPropagation());
  layer.appendChild(menu);
  const closeMenu = () => {
    menu.style.display = "none";
    menu.textContent = "";
  };
  const outside = (e: PointerEvent) => menu.style.display !== "none" && !menu.contains(e.target as Node) && closeMenu();
  window.addEventListener("pointerdown", outside, true);

  const world = (at: [number, number, number]) => new THREE.Vector3(at[0] / 1000, at[1] / 1000, at[2] / 1000).applyMatrix4(stage.root.matrixWorld);
  // One ray from the camera to each tag's point: something drawn and not cut away nearer than it hides it.
  // A point sits on its part's surface, so a few mm (and a hair of the distance) are allowed.
  const ray = new THREE.Raycaster();
  ray.firstHitOnly = true;
  const look = () => {
    const w = stage.renderer.domElement.clientWidth;
    const h = stage.renderer.domElement.clientHeight;
    if (!w || !h) return;
    const shown = meshes.filter((m) => m.mesh.visible && !isSeeThrough(m.mesh.material)).map((m) => m.mesh);
    const planes = stage.renderer.clippingPlanes;
    ray.firstHitOnly = !planes.length; // a cut: the nearest hit may be cut away, so every hit is needed
    let changed = false;
    for (const pin of list) {
      const q = world(pin.at);
      const ndc = q.clone().project(stage.camera);
      let hid = false;
      if (Math.abs(ndc.x) <= 1.2 && Math.abs(ndc.y) <= 1.2 && ndc.z >= -1 && ndc.z <= 1) {
        ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), stage.camera);
        const far = ray.ray.origin.distanceTo(q);
        ray.far = far;
        const hit = ray.intersectObjects(shown, false).find((x) => planes.every((pl) => pl.distanceToPoint(x.point) >= 0));
        hid = !!hit && hit.distance < far - Math.max(0.003, far * 0.004);
      }
      if (hid !== behind.has(pin.id)) {
        changed = true;
        if (hid) behind.add(pin.id);
        else behind.delete(pin.id);
      }
    }
    if (changed) stage.render();
  };

  const screenOf = (at: [number, number, number], w: number, h: number) => {
    p.set(at[0] / 1000, at[1] / 1000, at[2] / 1000).applyMatrix4(stage.root.matrixWorld).project(stage.camera);
    const off = p.z > 1 || p.z < -1 || Math.abs(p.x) > 1.2 || Math.abs(p.y) > 1.2;
    return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, off };
  };

  const place = () => {
    if (!list.length) return;
    const w = stage.renderer.domElement.clientWidth; // the canvas: what the camera projects onto
    const h = stage.renderer.domElement.clientHeight;
    stage.root.updateMatrixWorld();
    stage.camera.updateMatrixWorld();
    // The camera moved: the faint ones are worked out again once it stops (a ray per tag, not per frame),
    // and an open "+N" list closes.
    const lookNow = stage.camera.matrixWorld.elements.map((v) => v.toFixed(5)).join() + stage.camera.projectionMatrix.elements[0].toFixed(5) + list.length + stage.renderer.clippingPlanes.length;
    if (lookNow !== lastLook) {
      if (lastLook) closeMenu();
      lastLook = lookNow;
      clearTimeout(lookTimer);
      lookTimer = window.setTimeout(look, 160);
    }
    const spots = list.map((pin) => ({ id: pin.id, ...screenOf(pin.at, w, h) }));
    // Bubbles that would sit on each other are one, with "+N"; the hot or open one always leads its own.
    groups = clusterPins(spots, { w: W - 4, h: H - 4 }, [open, hot]);
    const lead = new Map<string, number>();
    for (const [id, members] of groups) lead.set(id, members.length - 1);
    for (const s of spots) {
      const el = tags.get(s.id)!;
      const extra = lead.get(s.id);
      el.style.display = s.off || extra === undefined ? "none" : "";
      if (s.off || extra === undefined) continue;
      const big = s.id === hot || s.id === open;
      el.style.transform = `translate(${s.x - 2}px, ${s.y - H - TAIL}px)${big ? " scale(1.18)" : ""}`;
      el.style.zIndex = big ? "1" : "";
      // Faint while its point is behind the model, unless it's the one being looked at.
      el.style.opacity = !big && behind.has(s.id) && !(groups.get(s.id) ?? []).some((m) => !behind.has(m)) ? "0.35" : "";
      const badge = el.querySelector<HTMLElement>("[data-n]")!;
      badge.style.display = extra ? "" : "none";
      badge.textContent = `+${extra}`;
      const stem = el.lastElementChild as HTMLElement;
      stem.style.height = `${TAIL}px`;
    }
    const at = open && list.find((x) => x.id === open);
    if (!at) {
      popup.style.display = "none";
      return;
    }
    const s = screenOf(at.at, w, h);
    popup.style.display = s.off ? "none" : "";
    if (s.off) return;
    // Above and right of the point, its tail at the bottom left; below it when there's no room above.
    const pw = popup.offsetWidth;
    const ph = popup.offsetHeight;
    const below = s.y - ph - 14 < 4;
    const x = Math.min(Math.max(4, s.x - 14), Math.max(4, w - pw - 4));
    const y = below ? s.y + 14 : s.y - ph - 14;
    popup.style.transform = `translate(${x}px, ${y}px)`;
    popup.dataset.below = below ? "1" : "";
    popup.style.setProperty("--tail-x", `${Math.min(Math.max(10, s.x - x - 7), pw - 24)}px`);
  };
  stage.beforeRender.push(place);

  const pins = (next: Pin[], onTap: ((id: string) => void) | null, onHover?: (id: string | null) => void) => {
    list = next;
    tap = onTap;
    hoverCb = onHover;
    for (const [id, el] of tags)
      if (!next.some((x) => x.id === id)) {
        el.remove();
        tags.delete(id);
        behind.delete(id);
      }
    closeMenu();
    lastLook = ""; // look again: the points may have moved
    for (const pin of next) {
      let el = tags.get(pin.id);
      if (!el) {
        el = document.createElement("button");
        el.type = "button";
        el.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px;padding:0;border:none;background:none;pointer-events:auto;cursor:pointer;transform-origin:2px ${H + TAIL}px;transition:transform 80ms`;
        // The bubble (its picture inside) and its tail, a thin stem down to the point.
        el.innerHTML = `<span data-b style="position:absolute;inset:0;border-radius:10px 10px 10px 3px;border:2px solid;overflow:hidden;display:flex;align-items:center;justify-content:center;font:700 10px/1 system-ui,sans-serif;color:white;box-shadow:0 1px 4px rgb(0 0 0/.4)"></span><span data-n style="display:none;position:absolute;right:-9px;top:-7px;min-width:18px;height:16px;padding:0 4px;border-radius:8px;background:#111827;color:white;font:700 10px/16px system-ui,sans-serif;text-align:center;box-shadow:0 1px 3px rgb(0 0 0/.4)"></span><span style="position:absolute;left:0;top:${H - 2}px;width:2px;border-radius:1px"></span>`;
        // Not a click on the model: no pick, no rotate.
        for (const ev of ["pointerdown", "mousedown", "touchstart", "contextmenu"]) el.addEventListener(ev, (e) => e.stopPropagation());
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          const members = groups.get(pin.id) ?? [pin.id];
          if (members.length > 1) return openGroup(members, e.currentTarget as HTMLElement);
          tap?.(pin.id);
        });
        el.addEventListener("mouseenter", () => hoverCb?.(pin.id));
        el.addEventListener("mouseleave", () => hoverCb?.(null));
        layer.insertBefore(el, popup);
        tags.set(pin.id, el);
      }
      const b = el.firstElementChild as HTMLElement;
      const stem = el.lastElementChild as HTMLElement;
      b.style.borderColor = pin.color;
      b.style.background = pin.avatar ? "#1e2433" : pin.color;
      stem.style.background = pin.color;
      if (pin.avatar) {
        let img = b.querySelector("img");
        if (!img) {
          b.textContent = "";
          img = document.createElement("img");
          img.referrerPolicy = "no-referrer";
          img.style.cssText = "width:100%;height:100%;object-fit:cover";
          img.alt = "";
          b.appendChild(img);
        }
        if (img.getAttribute("src") !== pin.avatar) img.src = pin.avatar;
      } else b.textContent = pin.initials;
      el.title = pin.title;
      el.setAttribute("aria-label", pin.title);
    }
    stage.render();
  };

  // A "+N" bubble: its points framed, so the tags come apart; when they're all at one spot (a few mm)
  // that can't help, so they're listed beside it instead, a tap opening one.
  const openGroup = (ids: string[], el: HTMLElement) => {
    const pts = ids.flatMap((id) => {
      const pin = list.find((x) => x.id === id);
      return pin ? [world(pin.at)] : [];
    });
    const box = new THREE.Box3().setFromPoints(pts);
    if (box.getSize(new THREE.Vector3()).length() > 0.004) {
      const pad = Math.max(0.01, box.getSize(new THREE.Vector3()).length() * 0.4);
      return frame(box.expandByScalar(pad));
    }
    menu.textContent = "";
    for (const id of ids) {
      const pin = list.find((x) => x.id === id);
      if (!pin) continue;
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = pin.title;
      b.style.cssText = `display:block;width:100%;text-align:left;padding:6px 8px;min-height:${coarse ? 40 : 30}px;border:none;border-left:3px solid ${pin.color};margin:2px 0;border-radius:4px;background:none;color:inherit;font:500 12px/1.3 system-ui,sans-serif;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap`;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        closeMenu();
        tap?.(id);
      });
      b.addEventListener("mouseenter", () => hoverCb?.(id));
      b.addEventListener("mouseleave", () => hoverCb?.(null));
      menu.appendChild(b);
    }
    menu.style.display = "";
    menu.style.color = getComputedStyle(layer).color;
    const r = el.getBoundingClientRect();
    const host = layer.getBoundingClientRect();
    const x = Math.min(Math.max(4, r.right - host.left + 6), Math.max(4, host.width - menu.offsetWidth - 4));
    const y = Math.min(Math.max(4, r.top - host.top), Math.max(4, host.height - menu.offsetHeight - 4));
    menu.style.transform = `translate(${x}px, ${y}px)`;
  };

  // A face: the middle of its triangles; an edge: its middle point; a corner: itself.
  const pickPoint = (): [number, number, number] | null => {
    const pk = newest();
    if (!pk || !meshes[pk.m]) return null;
    const t = topo.topoOf(pk.m);
    const q = new THREE.Vector3();
    if (pk.kind === "face") {
      const f = t.faces[pk.n];
      const g = meshes[pk.m].mesh.geometry;
      const idx = g.index!.array;
      const pos = g.getAttribute("position") as THREE.BufferAttribute;
      const r = new THREE.Vector3();
      for (const tri of f.tris) for (let k = 0; k < 3; k++) q.add(r.fromBufferAttribute(pos, idx[tri * 3 + k]));
      q.divideScalar(Math.max(1, f.tris.length * 3));
    } else if (pk.kind === "edge") {
      const pts = t.edges[pk.n].points;
      q.set(...pts[Math.floor(pts.length / 2)]);
    } else q.set(...t.corners[pk.n]);
    q.applyMatrix4(topo.placeOf(pk.m, pk.i)); // the copy's placement: model frame, metres
    return [Math.round(q.x * 1e5) / 100, Math.round(q.y * 1e5) / 100, Math.round(q.z * 1e5) / 100];
  };

  return {
    tools: {
      pins,
      pinHot: (id) => {
        hot = id;
        stage.render();
      },
      popupHost: () => popup,
      popupFor: (id) => {
        open = id;
        stage.render();
        // The popup's size is known once the page has drawn into it.
        requestAnimationFrame(() => stage.render());
      },
      pickPoint,
    },
    dispose: () => {
      const i = stage.beforeRender.indexOf(place);
      if (i >= 0) stage.beforeRender.splice(i, 1);
      clearTimeout(lookTimer);
      window.removeEventListener("pointerdown", outside, true);
      layer.remove();
    },
  };
}
