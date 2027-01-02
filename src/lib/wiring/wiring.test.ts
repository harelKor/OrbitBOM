import { describe, expect, it } from "vitest";
import { awgFor, wiringProblems } from "./check";
import { smallWiring } from "./fixture";
import { wiringData, wiringLines } from "./schema";
import { allKeys, boxKey, cableKey, countDone, isMade, madeKey, nextStep, stepKeys } from "./ticks";
import { cableGroups, canLines, components, legs, pdpSides } from "./view";
import { weighWiring } from "./weight";

describe("a robot's wiring", () => {
  it("is taken whole when it holds together", () => {
    const { data, lines } = smallWiring();
    expect(wiringData.safeParse(data).error).toBeUndefined();
    expect(wiringLines.safeParse(lines).error).toBeUndefined();
    expect(wiringProblems(data, lines)).toEqual([]);
  });

  it("says what's wrong in it", () => {
    const { data, lines } = smallWiring();
    data.cables[0].ch = 1;
    data.cables[0].awg = 18;
    data.steps[1].c = ["left", "can-a", "ghost"];
    lines.wires.pop();
    const text = wiringProblems(data, lines).join("\n");
    expect(text).toContain("PDP channel used twice: 1");
    expect(text).toContain("Wire too thin for its breaker: Right (18 AWG on 40 A)");
    expect(text).toContain("In no step: Right, Left to Right");
    expect(text).toContain("A step names a cable that isn't there: ghost");
    expect(text).toContain("Not drawn: Left to Right");
  });

  it("knows the thinnest wire for a breaker", () => expect([40, 30, 20, 10, 5].map(awgFor)).toEqual([12, 14, 18, 20, 22]));

  it("weighs what the robot gains: not the battery's side, nor what the CAD has", () => {
    const { data } = smallWiring();
    const w = weighWiring(data.weight);
    expect(w).toMatchObject({ totalG: 680, guessedG: 600 });
    expect(w.groups.map((g) => [g.group, g.g])).toEqual([["wire", 80], ["box", 600]]);
    expect(w.apart.map((r) => r.name)).toEqual(["roboRIO", "6 AWG, battery side"]);
    // A weight off the scale takes the estimate's place.
    expect(weighWiring(data.weight, { PDP: 550 })).toMatchObject({ totalG: 630, guessedG: 0 });
  });

  it("keeps a tick while its cable stays the same", () => {
    const { data } = smallWiring();
    const cable = data.cables[0];
    const key = cableKey(cable);
    expect(cableKey({ ...cable, step: 7, name: "Renamed" })).toBe(key);
    expect(cableKey({ ...cable, ch: 3 })).not.toBe(key);
    expect(cableKey({ ...cable, pieces: cable.pieces.map((p) => ({ ...p, cut: p.cut + 10 })) })).not.toBe(key);
  });

  it("goes to the first step with something left", () => {
    const { data } = smallWiring();
    const done = new Set(stepKeys(data, 0));
    expect(done).toEqual(new Set([boxKey("PDP"), boxKey("CANivore")]));
    expect(nextStep(data, new Set())).toBe(0);
    expect(nextStep(data, done)).toBe(1);
    expect(countDone(allKeys(data), done)).toEqual({ done: 2, of: 7 });
    expect(nextStep(data, new Set(allKeys(data)))).toBeNull();
    // After a step: past it, then round to one that was skipped; never the same one.
    expect(nextStep(data, new Set(), 0)).toBe(1);
    expect(nextStep(data, new Set(), data.steps.length - 1)).toBe(0);
  });

  it("a cable made on the bench isn't in the robot; one in the robot was made", () => {
    const { data } = smallWiring();
    const c = data.cables[0];
    expect(isMade(c, new Set())).toBe(false);
    expect(isMade(c, new Set([madeKey(c)]))).toBe(true);
    expect(isMade(c, new Set([cableKey(c)]))).toBe(true);
    expect(countDone(allKeys(data), new Set([madeKey(c)])).done).toBe(0);
  });

  it("lists every component with what goes to it", () => {
    const { data } = smallWiring();
    const groups = components(data);
    expect(groups.map((g) => [g.group, g.items.map((i) => i.name)])).toEqual([["power", ["PDP"]], ["can", ["CANivore"]], ["motor", ["Left", "Right"]]]);
    expect(groups[2].items[0].cables.map((c) => c.id)).toEqual(["left", "can-a", "can-b"]);
  });

  it("lists the cables by kind, the channels by side and the CAN line in order", () => {
    const { data } = smallWiring();
    expect(cableGroups(data).map((g) => [g.group, g.bus, g.cables.map((c) => c.id)])).toEqual([["power", false, ["left", "right"]], ["fast", true, ["can-a", "can-b"]]]);
    expect(cableGroups(data, "20").flatMap((g) => g.cables.map((c) => c.id))).toEqual(["right"]);
    expect(legs(data.cables[0].pieces)).toEqual([{ from: "PDP 20", to: "Right", red: 450, black: 460 }]);
    const sides = pdpSides(data);
    expect([sides.left.map((r) => r.cable?.name), sides.right.map((r) => r.ch)]).toEqual([["Left"], [20]]);
    expect(canLines(data)[0].stops).toEqual(["CANivore", "Left", "Right"]);
  });
});
