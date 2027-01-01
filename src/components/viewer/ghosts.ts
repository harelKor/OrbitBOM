// Isolate's ghosts (Harel, 2026-11-13): the parts left out drawn see-through only near the
// isolated parts, fading out with the distance from them. One slider sets both how far they
// reach and how clear the nearest are; at 0 there are none. The distance is measured in the
// shader, to the nearest of a few boxes round the isolated parts' copies.
import * as THREE from "three";

const MAX_BOXES = 24; // the shader's box slots; more copies than this share boxes
const PEAK_MIN = 0.06; // the nearest ghosts' opacity at the slider's low end…
const PEAK_MAX = 0.4; // …and at its top

// The slider (0–1) as how far the ghosts reach (metres) and how see-through the nearest are.
export function ghostReach(s: number, modelSize: number) {
  return { reach: Math.max(1e-4, modelSize * s), peak: PEAK_MIN + (PEAK_MAX - PEAK_MIN) * s };
}

// An assembly step's slider: nearly solid just before its end, where the parts themselves are drawn.
export function laterReach(s: number, modelSize: number) {
  return { reach: Math.max(1e-4, modelSize * s * (1 + 3 * s ** 4)), peak: PEAK_MIN + (0.85 - PEAK_MIN) * s * s };
}

// Boxes merged down to `max`: sorted along the longest side of all of them, then cut into
// even runs, each run one box.
export function mergeBoxes(boxes: THREE.Box3[], max = MAX_BOXES): THREE.Box3[] {
  if (boxes.length <= max) return boxes;
  const all = new THREE.Box3();
  boxes.forEach((b) => all.union(b));
  const size = all.getSize(new THREE.Vector3());
  const axis = size.x >= size.y && size.x >= size.z ? "x" : size.y >= size.z ? "y" : "z";
  const c = new THREE.Vector3();
  const sorted = boxes.map((b) => ({ b, at: b.getCenter(c)[axis] })).sort((p, q) => p.at - q.at);
  const out: THREE.Box3[] = [];
  for (let k = 0; k < max; k++) {
    const from = Math.floor((k * sorted.length) / max);
    const to = Math.floor(((k + 1) * sorted.length) / max);
    if (to <= from) continue;
    const box = new THREE.Box3();
    for (let i = from; i < to; i++) box.union(sorted[i].b);
    out.push(box);
  }
  return out;
}

export type GhostLook = {
  material: THREE.MeshStandardMaterial;
  around: (boxes: THREE.Box3[], modelSize: number, s: number, look?: typeof ghostReach) => void;
  plan: () => void; // every ghost alike wherever it is, a blue drawing of what isn't there yet
  dispose: () => void;
};

export function createGhostLook(): GhostLook {
  const uniforms = {
    ghostMin: { value: Array.from({ length: MAX_BOXES }, () => new THREE.Vector3()) },
    ghostMax: { value: Array.from({ length: MAX_BOXES }, () => new THREE.Vector3()) },
    ghostCount: { value: 0 },
    ghostReach: { value: 1 },
    ghostPeak: { value: PEAK_MIN },
    ghostPlan: { value: 0 },
  };
  const material = new THREE.MeshStandardMaterial({ color: 0xb4bcc8, roughness: 0.6, transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vGhostWorld;").replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      vec4 ghostAt = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        ghostAt = instanceMatrix * ghostAt;
      #endif
      vGhostWorld = ( modelMatrix * ghostAt ).xyz;`,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vGhostWorld;
        uniform vec3 ghostMin[ ${MAX_BOXES} ];
        uniform vec3 ghostMax[ ${MAX_BOXES} ];
        uniform int ghostCount;
        uniform float ghostReach;
        uniform float ghostPeak;
        uniform float ghostPlan;
        float ghostAlpha() {
          float d = 1e9;
          for ( int i = 0; i < ${MAX_BOXES}; i ++ ) {
            if ( i >= ghostCount ) break;
            vec3 out3 = max( max( ghostMin[ i ] - vGhostWorld, vGhostWorld - ghostMax[ i ] ), 0.0 );
            d = min( d, length( out3 ) );
          }
          float t = 1.0 - smoothstep( 0.0, ghostReach, d );
          return ghostPeak * t * t;
        }`,
      )
      .replace(
        "#include <opaque_fragment>",
        `#include <opaque_fragment>
        if ( ghostPlan > 0.5 ) {
          // Clear seen face on, bright where the part turns away: its outline says what it is.
          vec3 toEye = isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : normalize( vViewPosition );
          float rim = 1.0 - abs( dot( normalize( normal ), toEye ) );
          gl_FragColor = vec4( mix( vec3( 0.10, 0.28, 0.95 ), vec3( 0.45, 0.68, 1.0 ), rim ), 0.05 + 0.38 * rim * rim );
        } else gl_FragColor.a = ghostAlpha();
        if ( gl_FragColor.a < 0.004 ) discard;`,
      );
  };
  material.customProgramCacheKey = () => "ghost-fade";

  return {
    material,
    plan: () => void (uniforms.ghostPlan.value = 1),
    around: (boxes, modelSize, s, look = ghostReach) => {
      uniforms.ghostPlan.value = 0;
      const merged = mergeBoxes(boxes);
      merged.forEach((b, i) => {
        uniforms.ghostMin.value[i].copy(b.min);
        uniforms.ghostMax.value[i].copy(b.max);
      });
      uniforms.ghostCount.value = merged.length;
      const { reach, peak } = look(s, modelSize);
      uniforms.ghostReach.value = reach;
      uniforms.ghostPeak.value = peak;
    },
    dispose: () => material.dispose(),
  };
}
