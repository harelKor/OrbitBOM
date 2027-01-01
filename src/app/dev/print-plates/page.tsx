"use client";

import { useState } from "react";
import { Plates, type Loaded } from "@/components/fab/PlatesWindow";
import { block, join, ring } from "@/lib/print/samples";

// The print plates window on made-up parts: nothing saves, no files. Development only.
const shapes = [
  { id: "a", name: "1690-27-3101A spacer", mesh: ring(12, 5, 40), quantity: 24, material: "PLA", high: false },
  { id: "b", name: "1690-27-3102A bracket", mesh: join(block(60, 6, 40), block(6, 40, 40, 0, 6)), quantity: 8, material: "PLA", high: true },
  { id: "c", name: "1690-27-3103A flanged mount", mesh: join(block(20, 20, 30, 20, 20), block(60, 60, 5, 0, 0, 30)), quantity: 4, material: "PA-612 Black", high: false },
  { id: "d", name: "1690-27-3104A 36T HTD pulley", mesh: join(ring(28, 6, 2), ring(25, 6, 16)), quantity: 5, material: null, high: false },
  { id: "e", name: "1690-27-3105A long rail", mesh: block(300, 20, 12), quantity: 1, material: "PLA", high: false },
];
const data = (machine: string): Loaded => ({
  batch: { name: "Intake", machine, printer: null, parts: shapes.map((s) => ({ id: s.id, name: s.name, quantity: s.quantity, material: machine === "3d-markforged" ? "Onyx" : s.material, high: s.high, down: null })) },
  meshes: new Map(shapes.map((s) => [s.id, s.mesh])),
  failed: [],
});

export default function Page() {
  const [open, setOpen] = useState<Loaded | null>(null);
  if (process.env.NODE_ENV === "production") return null;
  return (
    <main className="flex gap-2 p-6">
      {["3d-bambu", "3d-markforged"].map((m) => (
        <button key={m} className="btn" onClick={() => setOpen(data(m))}>{m}</button>
      ))}
      {open && <Plates groupId={null} name="Intake" data={open} onClose={() => setOpen(null)} />}
    </main>
  );
}
