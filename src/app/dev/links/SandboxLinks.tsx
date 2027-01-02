"use client";

import { useEffect, useMemo, useState } from "react";
import { LinksLine } from "@/app/onshape/panel/live/links/LinksLine";
import type { Bridge } from "@/app/onshape/panel/live/useBridge";
import { LinksView } from "@/app/onshape/panel/links/LinksPage";
import type { LinksAnswer } from "@/lib/panel/links";
import type { Live } from "@/lib/panel/live";

// A made-up 300 Final that derives from its Basepart, and as much of Onshape's API as the page asks for.
const id = (n: number) => n.toString(16).padStart(24, "0");
const [DOC, WS, BASE, BWS, S400, W400] = [1, 2, 3, 4, 5, 6].map(id);
const [PLATES, PRINTS, FINAL, BP, BP2] = [11, 12, 13, 14, 15].map(id);
const V = (n: number) => id(1000 + n);
const NAMES = ["310-01A", "310-02A Side plate with a rather long name for one line", "310-03A", "320-01A", "Belt 60T", "Belt 60T", "330-01A", "Part 12"];
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

type Query = { deterministicIds: string[] };
type Feature = { featureId: string; featureType: string; name: string; parameters: { parameterId: string; namespace: string; partQuery: { btType: string; queries: Query[] } }[] };
const derive = (featureId: string, name: string, v: number, ids: string[], eid = BP): Feature => ({ featureId, featureType: "importDerived", name, parameters: [{ parameterId: "partStudio", namespace: `d${BASE}::v${V(v)}::e${eid}::m1`, partQuery: { btType: "", queries: [{ deterministicIds: ids }] } }] });

function onshape() {
  let n = 0;
  const tabs = [
    { id: PLATES, name: "plates", elementType: "PARTSTUDIO", microversionId: "a" },
    { id: PRINTS, name: "prints", elementType: "PARTSTUDIO", microversionId: "a" },
    { id: FINAL, name: "300 Final", elementType: "ASSEMBLY", microversionId: "a" },
  ];
  const features: Record<string, Feature[]> = { [PLATES]: [derive("F1", "Derived 1", 53, ["P0", "P1", "P2"])], [PRINTS]: [derive("F2", "Derived 1", 58, ["P0"], BP2), derive("F3", "Derived 2", 53, ["P4", "P5"])] };
  const partsOf = (v: number, eid: string) => (eid === BP ? NAMES : ["Spacer", "Roller end"]).flatMap((name, i) => (v >= 58 && i === 2 && eid === BP ? [] : [{ partId: `P${i}`, name, elementId: eid, material: { displayName: "Aluminum" } }]));
  const touch = (eid: string) => (tabs.find((t) => t.id === eid)!.microversionId = `m${++n}`);
  return async (method: string, path: string, data?: unknown): Promise<unknown> => {
    const eid = /\/e\/(\w+)/.exec(path)?.[1] ?? "";
    const v = Number(`0x${/\/v\/(\w+)/.exec(path)?.[1] ?? "0"}`) - 1000;
    await wait(method === "GET" ? 250 : 1200);
    if (method === "POST" && path.endsWith("/updatereferences")) {
      for (const m of (data as { referenceUpdates: { fromReference: { versionId: string }; toReference: { versionId: string } }[] }).referenceUpdates) for (const f of features[eid] ?? []) f.parameters[0].namespace = f.parameters[0].namespace.replace(m.fromReference.versionId, m.toReference.versionId);
      touch(eid);
      return "";
    }
    if (method === "POST" && /\/features(\/|$)/.test(path)) {
      const f = (data as { feature: Feature }).feature;
      const made = { ...f, featureId: f.featureId ?? `F${++n}` };
      features[eid] = [...(features[eid] ?? []).filter((x) => x.featureId !== made.featureId), made];
      touch(eid);
      return { feature: made, featureState: { featureStatus: "OK" } };
    }
    if (method === "POST" && /\/partstudios\/d\/\w+\/w\/\w+$/.test(path)) {
      tabs.push({ id: id(100 + ++n), name: (data as { name: string }).name, elementType: "PARTSTUDIO", microversionId: "a" });
      return { id: tabs.at(-1)!.id };
    }
    if (method === "POST") return { id: V(99), name: "V99" };
    if (/\/versions$/.test(path)) return [53, 54, 55, 56, 57, 58].map((x) => ({ id: V(x), name: x === 57 ? "V57 - back roller aluminum change" : `V${x}`, parent: V(x - 1), microversion: `${x}`, description: x === 58 ? "Two holes moved for the new motor" : "" }));
    if (/\/workspaces$/.test(path)) return [{ id: path.includes(BASE) ? BWS : WS, name: "Main", parent: V(58), canDelete: false }];
    if (/currentmicroversion/.test(path)) return { microversion: "58" };
    if (/\/elements/.test(path)) return path.includes(`/d/${DOC}/`) ? tabs : [BP, BP2].map((x, i) => ({ id: x, name: ["BasePart", "300 prints"][i], elementType: "PARTSTUDIO", microversionId: "1" }));
    if (/tessellated|features.*includeGeometryIds/.test(path)) throw new Error("Onshape: not in the sandbox");
    if (/\/assemblies\/.*\/features/.test(path)) return { features: [], featureStates: {} };
    if (/\/assemblies\//.test(path)) return path.includes(S400) ? { rootAssembly: { instances: ["410-01A", "410-02A"].map((name, i) => ({ id: `i${i}`, type: "Part", name: `${name} <1>`, partId: `Q${i}`, documentId: S400, elementId: BP })), occurrences: [0, 1].map((i) => ({ path: [`i${i}`], transform: [1, 0, 0, i, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] })) } } : { rootAssembly: { instances: [{ id: "x", type: "Part", name: "A <1>", partId: "1", documentId: DOC, elementId: PLATES }] } };
    if (/\/features/.test(path)) return { features: features[eid] ?? [], featureStates: {} };
    if (/massproperties/.test(path)) return { bodies: Object.fromEntries(NAMES.map((_, i) => [`P${i}`, { volume: [i + 1 + (v === 58 && i < 2 ? 0.1 : 0)], periphery: [6], centroid: [i, 0, 0], principalInertia: [1, 2, 3], mass: [1] }])) };
    if (/\/parts\//.test(path)) return path.includes(`/d/${DOC}/`) ? (features[eid] ?? []).flatMap((f) => f.parameters[0].partQuery.queries.flatMap((q) => q.deterministicIds)).map((p) => ({ partId: p, name: NAMES[Number(p.slice(1))] ?? p, elementId: eid })) : eid ? partsOf(v, eid) : [BP, BP2].flatMap((x) => partsOf(v, x));
    return { name: "300 Final" };
  };
}

const ANSWER: LinksAnswer = {
  here: { robotId: "r", robot: "Robot B", systemId: "s3", system: "300", model: "final", prefix: "" },
  can: true,
  sources: [
    { did: BASE, wid: BWS, eid: BP, systemId: "s3", system: "300", model: "basepart", newest: null },
    { did: S400, wid: W400, eid: FINAL, systemId: "s4", system: "400", model: "final", newest: { vid: V(58), name: "V12" } },
    { did: id(7), wid: id(8), eid: FINAL, systemId: "s5", system: "500", model: "final", newest: { vid: V(58), name: "V3" } },
  ],
  usedBy: [{ did: id(9), wid: id(8), name: "500", robot: null, tab: "plates", feature: "From 300", kind: "derive", srcEid: PLATES, vid: V(58), version: "V12 - fixes", parts: ["310-01A", "310-02A"] }],
  edges: [{ from: id(7), to: DOC }],
  names: { [DOC]: "300", [id(7)]: "500" },
};
const ROW = { id: "1", systemId: "s3", systemName: "300", name: "310-01A", onshapeName: "310-01A", number: null, status: "In process", color: "#f00", quantity: 2, made: 1, material: null, thumbUrl: null, href: "#", busy: { kind: "making", where: "Shop Fab", n: 1 } };
const LIVE = { robot: { id: "r", name: "Robot", label: null }, rows: { x: [ROW] }, comments: [], link: null, systemName: "300", word: "" } as unknown as Live;

export function SandboxLinks() {
  const [ready, setReady] = useState(false);
  const b = useMemo<Bridge>(() => {
    const call = onshape();
    const ask = async (what: string, more?: { method: string; path: string; data?: unknown }) => (what === "call" ? call(more!.method, more!.path, more!.data) : what === "parts" ? NAMES.map((name, i) => ({ partId: `P${i}`, name })) : 1);
    return { bridge: 2, place: { server: "https://cad.onshape.com", did: DOC, wvm: "w", wvmid: WS, eid: PLATES, kind: "partstudio", studios: [] }, items: [], measure: "", pin: null, again: 0, tell: () => {}, shown: 0, key: null, pop: null, popped: 0, tap: 0, ask: ask as Bridge["ask"] };
  }, []);
  useEffect(() => {
    const real = window.fetch;
    window.fetch = async (url, init) => (String(url) === "/api/panel/links" ? Response.json(ANSWER) : String(url) === "/api/panel/live" ? Response.json(LIVE) : real(url, init));
    const t = setTimeout(() => setReady(true));
    return () => {
      clearTimeout(t);
      window.fetch = real;
    };
  }, []);
  if (!ready) return null;
  return (
    <div className="flex flex-wrap gap-6 p-4">
      <div className="h-[46rem] w-105 max-w-full overflow-y-auto border border-line bg-surface">
        <LinksView b={b} query="" />
      </div>
      <div className="h-fit w-85 border border-line bg-surface text-sm">
        <LinksLine b={b} live={LIVE} query="" reload={() => {}} big={() => {}} />
      </div>
    </div>
  );
}
