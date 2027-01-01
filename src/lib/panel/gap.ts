import * as THREE from "three";
import type { MeshBVH } from "three-mesh-bvh";
import { ROUND_MM } from "./near";

// How close two parts are, for Neighbours' "Near what you picked". Apart from near.ts as it needs the 3D library:
// only the worker loads it.
const matrix = (t: number[]) => new THREE.Matrix4().fromArray(t).transpose(); // ours are row-major

// The smallest gap and its two points (mm, in the tab's frame), or null when it's more than `within`. 0: they touch or
// overlap. Both need a BVH; `ta` / `tb`: where each stands (4x4 row-major, metres).
export function smallestGap(a: THREE.BufferGeometry, ta: number[], b: THREE.BufferGeometry, tb: number[], within = ROUND_MM): { mm: number; a: [number, number, number]; b: [number, number, number] } | null {
  const ma = matrix(ta);
  const bToA = ma.clone().invert().multiply(matrix(tb));
  const at = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  const bt = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  const hit = (a.boundsTree as MeshBVH).closestPointToGeometry(b, bToA, at, bt, 0, within / 1000);
  if (!hit || hit.distance * 1000 > within) return null;
  const pa = at.point.applyMatrix4(ma).multiplyScalar(1000);
  const pb = bt.point.applyMatrix4(matrix(tb)).multiplyScalar(1000);
  return { mm: pa.distanceTo(pb), a: [pa.x, pa.y, pa.z], b: [pb.x, pb.y, pb.z] };
}
