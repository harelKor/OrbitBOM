"use client";

import { useEffect, useState } from "react";
import { Assembly } from "@/app/(app)/robots/[robotId]/assembly/Assembly";
import type { ViewerModel } from "@/components/dashboard/ModelCanvas";
import type { StepCamera } from "@/db/schema";
import { ALL_NEW, newShot, type StepGuide } from "@/lib/assembly/guide";
import type { PartStock } from "@/lib/assembly/stock";
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";

const ROBOT = "00000000-0000-4000-8000-000000000000";
const sysId = (g: number) => `00000000-0000-4000-8000-00000000000${g + 1}`;

// Made-up parts, sub-assemblies and steps over the sandbox robot: each system's parts fall in two
// sub-assemblies by name, some sit straight in the system; the robot's column places each system.
function fake(model: ViewerModel, names: Record<string, string>): AssemblyData {
  const systems = (model.groups ?? []).map((g, i) => ({ id: sysId(i), name: g.name }));
  const seen = new Map<string, AssemblyPart>();
  for (const p of model.placements) {
    const g = p.g ?? 0;
    const name = names[p.k] ?? "Part";
    const subDigit = /standoff|gusset/i.test(name) ? 2 : /tube|rail/i.test(name) ? 1 : 0;
    const old = seen.get(p.k);
    if (old) old.qty++;
    else seen.set(p.k, { key: p.k, id: p.k, systemId: sysId(g), name, number: `1690-26-${g + 1}${subDigit}1-0${(seen.size % 9) + 1}`, qty: 1, sub: subDigit ? `${g + 1}${subDigit}` : null, cots: false, thumbUrl: null });
  }
  // COTS hardware with no 3D placement, as hand-added COTS cards are.
  systems.forEach((s, g) =>
    ["#10-32 x 0.5 in SHCS", "#10-32 Nylock nut", "1/2 in hex bearing"].forEach((name, i) =>
      seen.set(`id:cots-${g}-${i}`, { key: `id:cots-${g}-${i}`, id: `cots-${g}-${i}`, systemId: s.id, name, number: null, qty: 16, sub: null, cots: true, thumbUrl: null }),
    ),
  );
  const parts = [...seen.values()];
  // Made-up stock: most parts here, some at a machine, at QA, on order (one late), a few short.
  parts.forEach((p, i) => {
    const all: PartStock = { have: p.qty, inStock: true, inRobot: 0, made: 0, status: "In Stock", where: { kind: "unreleased" }, due: null, item: null, place: i % 5 ? "sandbox-drawer" : null, sent: i % 7 === 3 };
    const late: Partial<PartStock>[] = [
      { have: 0, made: Math.floor(p.qty / 2), status: "In Process", where: { kind: "machine", name: "CNC", factory: false }, coming: { copies: p.qty, how: "made" } },
      { have: 0, status: "Ready for QA", where: { kind: "qa" }, coming: { copies: p.qty, how: "qa" } },
      { have: 0, status: "In Factory", where: { kind: "machine", name: "Zivudim", factory: true }, coming: { copies: p.qty, how: "made" } },
    ];
    const bought: Partial<PartStock>[] = [
      {},
      { have: 10, where: { kind: "route" }, due: "2027-02-12", coming: { copies: p.qty, how: "order", vendor: "WCP", order: "WCP|2027-02-12" } },
      { have: 0, where: { kind: "route" }, due: "2026-12-01", coming: { copies: p.qty, how: "order", vendor: "AndyMark", order: "AndyMark|2026-12-01" } },
    ];
    p.stock = { ...all, ...(p.cots ? bought[i % 3] : i % 4 === 1 ? { inStock: false, ...late[i % 3] } : {}) };
  });
  const step = (o: Partial<AssemblyStep>): AssemblyStep => ({
    id: crypto.randomUUID(),
    systemId: sysId(0),
    subCode: null,
    position: 0,
    kind: "step",
    subRef: null,
    systemRef: null,
    title: "",
    body: "",
    critical: false,
    partKeys: [],
    stepRefs: [],
    camera: null,
    imageKey: null,
    imageUrl: null,
    tick: null,
    ...o,
  });
  const of = (g: number, sub: string | null) => parts.filter((p) => p.systemId === sysId(g) && p.sub === sub).map((p) => p.key);
  const steps: AssemblyStep[] = [];
  systems.forEach((s, g) => {
    const loose = of(g, null);
    steps.push(step({ systemId: s.id, position: 0, title: "Lay out the base parts", body: "Put the loose parts on the bench in this orientation.", partKeys: loose, tick: g === 0 ? { by: "Noa", at: new Date().toISOString() } : null }));
    steps.push(step({ systemId: s.id, position: 1, kind: "sub", subRef: `${g + 1}1`, title: "" }));
    steps.push(step({ systemId: s.id, position: 2, kind: "sub", subRef: `${g + 1}2`, title: "", critical: g === 1 }));
    const a = of(g, `${g + 1}1`);
    const first = step({ systemId: s.id, subCode: `${g + 1}1`, position: 0, title: "First tubes", body: "Square them up before tightening.", partKeys: a.slice(0, 1), tick: { by: "Ido", at: new Date().toISOString() } });
    steps.push(first);
    steps.push(step({ systemId: s.id, subCode: `${g + 1}1`, position: 1, title: "The rest of the tubes", body: "Start every screw by hand first.", critical: true, partKeys: [...a.slice(1), `id:cots-${g}-0`, `id:cots-${g}-1`], guide: g === 0 ? pictures(a[0], a[1]) : null }));
    if (g === 0) steps.push(step({ systemId: s.id, subCode: "11", position: 3, title: "Bolt the corners", partKeys: [`id:cots-${g}-2`], draft: true, guide: { ...pictures(a[0], a[1]), titleHe: "הברגת הפינות" } }));
    steps.push(step({ systemId: s.id, subCode: `${g + 1}1`, position: 2, title: "Check square", body: "Measure both diagonals; they must match within 1 mm.", partKeys: [], stepRefs: [first.id] }));
  });
  systems.forEach((s, g) => steps.push(step({ systemId: null, position: g, kind: "system", systemRef: s.id })));
  const subs = systems.flatMap((s, g) => [
    { systemId: s.id, code: `${g + 1}1`, name: g === 0 ? "Frame box" : `Tubes ${g + 1}` },
    { systemId: s.id, code: `${g + 1}2`, name: `Gussets ${g + 1}` },
  ]);
  return { systems, parts, subs, steps };
}

// A step with everything on it: pictures, parts sliding in, labels, a cut, tools, a check, and right
// and wrong. The numbers are the sandbox frame's (lib/model/sandbox.ts), in mm.
function pictures(rail: string, side: string): StepGuide {
  const camera = (dir: [number, number, number], half: number): StepCamera => ({ target: [0.35, 0.04, -0.35], dir, half, projection: "ortho" });
  return {
    titleHe: "שאר הקורות",
    tools: ["4 mm hex key", "Rubber mallet"],
    check: { en: "Both diagonals are the same, within 1 mm.", he: "שני האלכסונים שווים, עד 1 מ״מ הבדל." },
    warn: { en: "Holes up: turned the other way, the gussets can't be screwed on.", he: "החורים למעלה: הפוך, אי אפשר להבריג את הגוסטים." },
    why: { en: "Before the gussets: they close the frame and the tubes can't get in after.", he: "לפני הגוסטים: הם סוגרים את המסגרת ואז הקורות לא נכנסות." },
    shots: [
      { ...newShot(camera([1, 0.9, 1], 0.42)), text: { en: "Lower the two side tubes onto the rails.", he: "הורידו את שתי קורות הצד על המסילות." }, moves: [{ items: [ALL_NEW], path: [[0, 0, 160]], start: 0, end: 1, at: [[50, 350, 75], [650, 350, 75]] }] },
      { ...newShot(camera([0.4, 0.7, 1], 0.3)), text: { en: "Line up the ends with the rail's edge.", he: "ישרו את הקצוות עם שפת המסילה." }, clear: [rail], labels: [{ item: side, at: [62, 25, 50], d: [70, -50], text: { en: "Flush here", he: "ישר כאן" } }] },
      { ...newShot(camera([0.3, 0.5, -1], 0.25)), turn: true, text: { en: "The tube sits flat on the rail, no gap.", he: "הקורה יושבת ישר על המסילה, בלי רווח." }, cut: { axis: "y", at: 350, flip: true } },
    ],
    flip: { item: side, axis: "x", camera: camera([1, 0.9, 1], 0.42), cut: null, ok: { en: "Holes facing up", he: "חורים כלפי מעלה" }, bad: { en: "Holes facing down", he: "חורים כלפי מטה" }, okKey: null, badKey: null },
  };
}

export function SandboxAssembly() {
  const [data, setData] = useState<AssemblyData | null>(null);
  // ?from=/folder: a real system saved there as data.json and model.json (never committed).
  const [model, setModel] = useState("/api/dev/assembly");
  useEffect(() => {
    let cancelled = false;
    const from = new URLSearchParams(location.search).get("from");
    if (from?.startsWith("/") && !from.startsWith("//")) {
      fetch(`${from}/data.json`)
        .then((r) => r.json())
        .then((d: AssemblyData) => {
          if (cancelled) return;
          setModel(`${from}/model.json`);
          setData(d);
        });
      return () => {
        cancelled = true;
      };
    }
    fetch("/api/dev/assembly")
      .then((r) => r.json())
      .then((d: { model: ViewerModel; names: Record<string, string> }) => !cancelled && setData(fake(d.model, d.names)));
    return () => {
      cancelled = true;
    };
  }, []);
  if (!data) return <p className="p-6 text-sm text-muted">Loading the sandbox…</p>;
  return <Assembly robotId={ROBOT} robotName="Sandbox bot" data={data} builtAt="sandbox" canEdit canTick me={{ id: "me", name: "Noa" }} modelUrl={model} />;
}
