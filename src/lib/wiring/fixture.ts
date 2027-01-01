import type { WiringData, WiringLines } from "./types";

// A wiring small enough to read, for tests: two motors on the PDP, one CAN line, one box whose place is a guess.
const power = (id: string, name: string, ch: number): WiringData["cables"][number] => ({
  id,
  name,
  kind: "power",
  ch,
  awg: 12,
  breaker: 40,
  motor: true,
  from: "PDP",
  to: name,
  step: 1,
  pieces: [
    { from: `PDP ${ch}`, to: name, pole: "+", mm: 400, cut: 450 },
    { from: `PDP ${ch}`, to: name, pole: "-", mm: 410, cut: 460 },
  ],
});
export const smallWiring = (): { data: WiringData; lines: WiringLines } => ({
  data: {
    name: "Test bot",
    size: 100,
    joints: [],
    notes: [],
    views: [],
    steps: [
      { t: "Place the electronics", v: [[0, 0, 0], [0, 0, -1], 500], c: [], boxes: ["PDP", "CANivore"], say: "Place them.", do: [] },
      { t: "Motors", v: [[0, 0, 0], [0, 0, -1], 500], c: ["left", "right", "can-a", "can-b"], say: "Wire them.", do: [] },
      { t: "Ties", v: [[0, 0, 0], [0, 0, -1], 500], c: [], say: "Tie them.", do: [], all: 1 },
    ],
    labels: [],
    cables: [
      power("right", "Right", 20),
      power("left", "Left", 1),
      { id: "can-a", name: "CANivore to Left", kind: "can", bus: "fast", from: "CANivore", to: "Left", step: 1, pieces: [{ from: "CANivore", to: "Left", mm: 300, cut: 340 }] },
      { id: "can-b", name: "Left to Right", kind: "can", bus: "fast", from: "Left", to: "Right", step: 1, pieces: [{ from: "Left", to: "Right", mm: 300, cut: 340 }] },
    ],
    boxes: [
      { name: "PDP", group: "power", at: [0, 0, 50] },
      { name: "CANivore", group: "can", at: [90, 0, 50], assumed: "Its place is a guess." },
    ],
    parts: [],
    ports: [
      { ch: 1, at: [30, -50, 50] },
      { ch: 20, at: [-30, -50, 50] },
    ],
    weight: [
      { name: "12 AWG", group: "wire", amount: 2, unit: "m", eachG: 40, from: "listed" },
      { name: "PDP", group: "box", amount: 1, unit: "pcs", eachG: 600, from: "estimate" },
      { name: "roboRIO", group: "box", amount: 1, unit: "pcs", eachG: 300, from: "listed", inCad: true },
      { name: "6 AWG, battery side", group: "wire", amount: 0.5, unit: "m", eachG: 150, from: "listed", battery: true },
    ],
  } as WiringData,
  lines: {
    wires: ["left", "right", "can-a", "can-b"].map((c) => ({ c, k: c.startsWith("can") ? "can" : "power", d: 4, pts: [[0, 0, 0], [10, 0, 0]] })),
    plugs: [],
    ties: [],
  } as unknown as WiringLines,
});
