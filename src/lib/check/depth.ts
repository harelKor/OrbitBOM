import * as THREE from "three";
import type { MeshBVH } from "three-mesh-bvh";

// How deep two parts are in each other: the deepest any point of either's surface lies inside the
// other. Measured, not read off the triangles that cross: how far one triangle goes past another
// says how the mesh was cut up (a Ø10 pin through a 6 mm plate read 20 mm). Part frames, metres.

// Distance to a closed mesh's surface: more than 0 inside its material, less outside. The nearest
// face says which side; near an edge the nearest point can sit on two faces, and rays settle those
// (an odd number of crossings along two skewed directions). `faceIndex`: the nearest triangle.
export type Signed = ((p: THREE.Vector3) => number) & { faceIndex: number };
const RAYS = [new THREE.Vector3(0.5773, 0.5774, 0.5775).normalize(), new THREE.Vector3(-0.3127, 0.8341, -0.4545).normalize()];
export function signedDistance(geometry: THREE.BufferGeometry): Signed {
  const bvh = geometry.boundsTree as MeshBVH;
  const tri = new THREE.Triangle();
  const n = new THREE.Vector3();
  const hit = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  const ray = new THREE.Ray();
  const byRays = (p: THREE.Vector3) => RAYS.every((d) => bvh.raycast(ray.set(p, d), THREE.DoubleSide).filter((h) => h.distance > 1e-7).length % 2 === 1);
  const at = ((p: THREE.Vector3) => {
    if (!bvh.closestPointToPoint(p, hit)) return -Infinity;
    at.faceIndex = hit.faceIndex;
    if (hit.distance < 1e-7) return 0;
    triangle(geometry, hit.faceIndex, tri).getNormal(n);
    const along = n.dot(ray.origin.copy(p).sub(hit.point)) / hit.distance;
    const inside = Math.abs(along) > 0.99 ? along < 0 : byRays(p);
    return inside ? hit.distance : -hit.distance;
  }) as Signed;
  at.faceIndex = 0;
  return at;
}

function triangle(g: THREE.BufferGeometry, f: number, out: THREE.Triangle): THREE.Triangle {
  const pos = g.attributes.position.array;
  const idx = g.index!.array;
  out.a.fromArray(pos, idx[f * 3] * 3);
  out.b.fromArray(pos, idx[f * 3 + 1] * 3);
  out.c.fromArray(pos, idx[f * 3 + 2] * 3);
  return out;
}

// Whether a mesh closes round a solid: only then does it have an inside.
const closed = new WeakMap<THREE.BufferGeometry, boolean>();
export function isClosed(g: THREE.BufferGeometry): boolean {
  const kept = closed.get(g);
  if (kept !== undefined) return kept;
  const t = new THREE.Triangle();
  const cross = new THREE.Vector3();
  const sum = new THREE.Vector3();
  let all = 0;
  let volume = 0;
  const count = g.index ? g.index.count / 3 : 0;
  for (let i = 0; i < count; i++) {
    triangle(g, i, t);
    cross.subVectors(t.b, t.a).cross(t.c.clone().sub(t.a));
    sum.add(cross);
    all += cross.length();
    volume += cross.dot(t.a);
  }
  const ok = all > 0 && sum.length() < 1e-3 * all && volume > 0;
  closed.set(g, ok);
  return ok;
}

const ENOUGH = 0.1e-3; // m: found to this (a tenth of a millimetre is what's shown), or to 3% of a deep one
const MOST_LOOKS = 12_000; // about a third of a second; past this it's the best found when surely close, else no number

// How deep, or null when it can't be said: a mesh that doesn't close, or one too fiddly to finish.
// `bToA` puts b in a's frame. Looks at the triangles that could still hold a deeper point first,
// halving them until none can (the distance changes no faster than the point moves).
export function overlapDepth(a: THREE.BufferGeometry, b: THREE.BufferGeometry, bToA: THREE.Matrix4): number | null {
  if (!a.boundsTree || !b.boundsTree || !isClosed(a) || !isClosed(b)) return null;
  const aToB = bToA.clone().invert();
  type Piece = { most: number; looked: boolean; p: THREE.Vector3[]; side: 0 | 1 };
  const sides = [
    { of: a, to: aToB, other: b, sd: signedDistance(b) },
    { of: b, to: bToA, other: a, sd: signedDistance(a) },
  ] as const;
  const heap: Piece[] = [];
  const up = (x: Piece) => {
    let i = heap.push(x) - 1;
    for (; i > 0; ) {
      const parent = (i - 1) >> 1;
      if (heap[parent].most >= x.most) break;
      heap[i] = heap[parent];
      heap[(i = parent)] = x;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= heap.length) break;
        if (k + 1 < heap.length && heap[k + 1].most > heap[k].most) k++;
        if (heap[k].most <= last.most) break;
        heap[i] = heap[k];
        i = k;
      }
      heap[i] = last;
    }
    return top;
  };

  const box = new THREE.Box3();
  const t = new THREE.Triangle();
  sides.forEach(({ of, to, other }, side) => {
    if (!other.boundingBox) other.computeBoundingBox();
    const room = other.boundingBox!;
    const inRoom = room.clone().applyMatrix4(to.clone().invert());
    (of.boundsTree as MeshBVH).shapecast({
      intersectsBounds: (b3: THREE.Box3) => b3.intersectsBox(inRoom),
      intersectsTriangle: (_t: THREE.Triangle, i: number) => {
        triangle(of, i, t);
        const p = [t.a, t.b, t.c].map((v) => v.clone().applyMatrix4(to));
        box.setFromPoints(p);
        // No deeper than from the other's box, on whichever side is nearest.
        const most = Math.min(...(["x", "y", "z"] as const).map((k) => Math.min(box.max[k] - room.min[k], room.max[k] - box.min[k], (room.max[k] - room.min[k]) / 2)));
        if (most > 0) up({ most, looked: false, p, side: side as 0 | 1 });
        return false;
      },
    });
  });

  let best = 0;
  const c = new THREE.Vector3();
  const near = new THREE.Vector3();
  for (let looks = 0; heap.length; ) {
    const x = pop();
    if (x.most - best <= Math.max(ENOUGH, best * 0.03)) return best;
    if (!x.looked) {
      if (++looks > MOST_LOOKS) return x.most - best < Math.max(1.5 * ENOUGH, best * 0.1) ? best : null;
      const { sd, other } = sides[x.side];
      c.copy(x.p[0]).add(x.p[1]).add(x.p[2]).divideScalar(3);
      const d = sd(c);
      best = Math.max(best, d);
      // Two limits on the whole piece: the middle's depth plus the way to its corners; and, as no point
      // is deeper than its distance to any one face, the farthest corner from the nearest face.
      triangle(other, sd.faceIndex, t);
      const most = Math.min(x.most, d + Math.max(...x.p.map((p) => p.distanceTo(c))), Math.max(...x.p.map((p) => t.closestPointToPoint(p, near).distanceTo(p))));
      if (most > best) up({ ...x, most, looked: true });
      continue;
    }
    const [p, q, r] = x.p;
    const [l0, l1, l2] = [p.distanceTo(q), q.distanceTo(r), r.distanceTo(p)];
    const [e, f, g] = l0 >= l1 && l0 >= l2 ? [p, q, r] : l1 >= l2 ? [q, r, p] : [r, p, q];
    const m = e.clone().add(f).multiplyScalar(0.5);
    up({ most: x.most, looked: false, p: [e, m, g], side: x.side });
    up({ most: x.most, looked: false, p: [m, f, g], side: x.side });
  }
  return best;
}

// Whether `inner` lies in `outer`'s material (not in its bore): told by its corners, for two parts
// whose surfaces don't cross. `toOuter` puts inner in outer's frame.
export function buriedIn(outer: THREE.BufferGeometry, inner: THREE.BufferGeometry, toOuter: THREE.Matrix4, deeper: number): boolean {
  if (!outer.boundsTree || !isClosed(outer)) return false;
  const sd = signedDistance(outer);
  const pos = inner.attributes.position;
  const v = new THREE.Vector3();
  const step = Math.max(1, Math.floor(pos.count / 12));
  let deep = 0;
  let seen = 0;
  for (let i = 0; i < pos.count; i += step, seen++) if (sd(v.fromBufferAttribute(pos, i).applyMatrix4(toOuter)) > deeper) deep++;
  return deep * 2 > seen;
}
