import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { topology } from "@/lib/model/topology";
const D = "C:/Users/harel/OrbitBOM/.claude/worktrees/nine-asm-apart/cad-work/step-site/1691-26-400_Final/";
export function load() {
  const sys = JSON.parse(readFileSync(D + "system.json", "utf8"));
  let bytes = 0;
  const t0 = performance.now(); let tt = 0;
  const list = sys.parts.flatMap((p: any) => {
    const g0 = JSON.parse(gunzipSync(readFileSync(`${D}solids/${p.solid}.json.gz`)).toString());
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(g0.positions, (v: number) => v / 1000), 3));
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(g0.indices), 1));
    (g as any).boundsTree = new MeshBVH(g);
    const a = performance.now();
    g.userData.topology = topology(g.attributes.position.array as Float32Array, g.index!.array as Uint32Array);
    tt += performance.now() - a;
    bytes += g.attributes.position.array.byteLength + g.index!.array.byteLength;
    return p.copies.map((t: number[], i: number) => ({ key: `${p.name}#${i}`, name: p.name, geometry: g, matrix: new THREE.Matrix4().set(...(t as Parameters<THREE.Matrix4["set"]>)) }));
  });
  console.log("loaded", list.length, "copies", (bytes / 1e6).toFixed(1), "MB; topology", tt.toFixed(0), "ms; all", (performance.now() - t0).toFixed(0));
  return list;
}
