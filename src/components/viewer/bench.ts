// The dark bench under an assembly step's parts, and the hex key that drives its screws (Harel,
// 2026-12-26). Both sit in the model's own frame (metres, Z up) and are never picked.
import * as THREE from "three";

const MAX_SHADOWS = 24;

export type Bench = {
  // The bench under these: its rectangle (model x, y), height, and what stands or lies on it, for the soft shadows.
  set: (at: { box: THREE.Box2; z: number; on: THREE.Box2[] } | null) => void;
  show: (on: boolean) => void;
  // The hex key with its tip at `tip`, along `axis` (out of the screw), turned by `turn`; `r`: the key's
  // half width. `seen` 0..1. Null: away.
  key: (k: { tip: THREE.Vector3; axis: THREE.Vector3; turn: number; r: number; seen: number } | null) => void;
  dispose: () => void;
};

export function createBench(root: THREE.Object3D): Bench {
  const shadows = Array.from({ length: MAX_SHADOWS }, () => new THREE.Vector4());
  const mat = new THREE.ShaderMaterial({
    uniforms: { halfSize: { value: new THREE.Vector2(1, 1) }, radius: { value: 0.03 }, cell: { value: 0.025 }, shadows: { value: shadows }, count: { value: 0 }, soft: { value: 0.01 } },
    vertexShader: `varying vec2 at;
uniform vec2 halfSize;
void main() {
  at = position.xy * halfSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 0.0, 1.0);
}`,
    fragmentShader: `varying vec2 at;
uniform vec2 halfSize;
uniform float radius;
uniform float cell;
uniform float soft;
uniform int count;
uniform vec4 shadows[${MAX_SHADOWS}];
float box(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
void main() {
  float d = box(at, halfSize, radius);
  float px = fwidth(d);
  if (d > px) discard;
  vec3 c = mix(vec3(0.105, 0.125, 0.170), vec3(0.150, 0.175, 0.235), clamp(1.0 + d / (max(halfSize.x, halfSize.y) * 0.9), 0.0, 1.0));
  c = mix(vec3(0.165, 0.19, 0.25), c, 0.35 + 0.65 * smoothstep(0.0, max(halfSize.x, halfSize.y), -d));
  // A pegboard's dots, gone before they'd flicker far away.
  vec2 g = (fract(at / cell + 0.5) - 0.5) * cell;
  float fine = fwidth(at.x) + fwidth(at.y);
  float dots = (1.0 - smoothstep(cell * 0.05, cell * 0.05 + fine, length(g))) * (1.0 - smoothstep(cell * 0.1, cell * 0.35, fine));
  c = mix(c, vec3(0.30, 0.34, 0.43), dots * 0.7);
  float shade = 0.0;
  for (int i = 0; i < ${MAX_SHADOWS}; i++) {
    if (i >= count) break;
    vec4 s = shadows[i];
    shade = max(shade, 1.0 - smoothstep(-soft, soft * 2.0, box(at - s.xy, s.zw, min(s.z, s.w) * 0.4)));
  }
  c *= 1.0 - 0.5 * shade;
  // The rim catches a little light.
  c += vec3(0.10, 0.115, 0.15) * (1.0 - smoothstep(0.0, px * 2.0, -d));
  gl_FragColor = vec4(c, 1.0 - smoothstep(-px, px, d));
}`,
    transparent: true,
    side: THREE.FrontSide, // seen from below it isn't in the way
  });
  const top = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  top.frustumCulled = false;
  top.renderOrder = -1;
  top.visible = false;
  top.raycast = () => {};
  root.add(top);

  const steel = new THREE.MeshStandardMaterial({ color: "#aeb6c6", roughness: 0.35, metalness: 0.4, transparent: true });
  const grip = new THREE.MeshStandardMaterial({ color: "#19b5d8", roughness: 0.5, transparent: true });
  const tool = new THREE.Group();
  const bar = (g: THREE.BufferGeometry, m: THREE.Material, place: (o: THREE.Mesh) => void) => {
    const o = new THREE.Mesh(g, m);
    o.raycast = () => {};
    o.frustumCulled = false;
    place(o);
    tool.add(o);
  };
  // In half widths of the key, Z out of the screw.
  bar(new THREE.CylinderGeometry(1, 1, 34, 6), steel, (o) => (o.rotation.set(Math.PI / 2, 0, 0), o.position.set(0, 0, 16)));
  bar(new THREE.CylinderGeometry(1.9, 1.9, 15, 20), grip, (o) => (o.rotation.set(Math.PI / 2, 0, 0), o.position.set(0, 0, 20)));
  bar(new THREE.SphereGeometry(1.15, 12, 8), steel, (o) => o.position.set(0, 0, 33));
  bar(new THREE.CylinderGeometry(1, 1, 14, 6), steel, (o) => (o.rotation.set(0, 0, Math.PI / 2), o.position.set(7, 0, 33)));
  tool.visible = false;
  root.add(tool);
  const Z = new THREE.Vector3(0, 0, 1);
  const spin = new THREE.Quaternion();
  let given = false;

  return {
    set: (at) => {
      given = !!at;
      if (!at) return void (top.visible = false);
      const c = at.box.getCenter(new THREE.Vector2());
      const s = at.box.getSize(new THREE.Vector2()).multiplyScalar(0.5);
      top.position.set(c.x, c.y, at.z);
      const big = Math.max(s.x, s.y);
      mat.uniforms.halfSize.value.copy(s);
      mat.uniforms.radius.value = big * 0.07;
      mat.uniforms.cell.value = big > 0.5 ? 0.05 : big > 0.12 ? 0.025 : 0.01;
      mat.uniforms.soft.value = big * 0.018;
      const on = at.on.slice(0, MAX_SHADOWS);
      mat.uniforms.count.value = on.length;
      on.forEach((b, i) => {
        const m = b.getCenter(new THREE.Vector2()).sub(c);
        const h = b.getSize(new THREE.Vector2()).multiplyScalar(0.5);
        shadows[i].set(m.x, m.y, h.x, h.y);
      });
      top.visible = true;
    },
    show: (on) => void (top.visible = on && given),
    key: (k) => {
      tool.visible = !!k && k.seen > 0.01;
      if (!k || !tool.visible) return;
      tool.position.copy(k.tip);
      tool.quaternion.setFromUnitVectors(Z, k.axis).multiply(spin.setFromAxisAngle(Z, k.turn));
      tool.scale.setScalar(k.r);
      steel.opacity = grip.opacity = k.seen;
    },
    dispose: () => {
      root.remove(top, tool);
      top.geometry.dispose();
      mat.dispose();
      tool.children.forEach((o) => (o as THREE.Mesh).geometry.dispose());
      steel.dispose();
      grip.dispose();
    },
  };
}
