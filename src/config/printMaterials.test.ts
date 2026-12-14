import { describe, expect, it } from "vitest";
import { importSetup, PRINT_MATERIALS } from "./autoSetup";
import { materialColorGroup } from "./materialColors";
import { partInfill, printInfill, teamPrintMaterial } from "./printMaterials";

const print = (name: string) => PRINT_MATERIALS.find((p) => p.match.test(name));

describe("team print materials", () => {
  it("maps each Onshape name to its base material, printer and infill", () => {
    const got = ["PLA High", "PLA Low", "PA-612 High", "PA-612 Low", "Markforged", "Nylon SLS"].map((n) => {
      const m = teamPrintMaterial(n)!;
      return [m.material, m.machine, m.infill ?? null];
    });
    expect(got).toEqual([
      ["PLA", "3d-bambu", "High"],
      ["PLA", "3d-bambu", "Low"],
      ["PA612", "3d-bambu", "High"],
      ["PA612", "3d-bambu", "Low"],
      ["Onyx", "3d-markforged", null],
      ["SLS", "3d-pcbway", null],
    ]);
  });

  it("ignores case and takes PA612 / PA 612 spellings", () => {
    expect(teamPrintMaterial("pla high")?.name).toBe("PLA High");
    expect(teamPrintMaterial("PA612 Low")?.name).toBe("PA-612 Low");
    expect(teamPrintMaterial("PA 612 high")?.name).toBe("PA-612 High");
    expect(teamPrintMaterial("MARKFORGED")?.name).toBe("Markforged");
    expect(teamPrintMaterial("nylon-sls")?.name).toBe("Nylon SLS");
  });

  it("leaves other materials alone", () => {
    for (const n of ["PLA", "PA612", "Onyx", "Nylon", "Aluminum - 6061", "Highlight PLA", null]) expect(teamPrintMaterial(n)).toBeUndefined();
  });

  it("wins over the generic print rules", () => {
    expect(print("Nylon SLS")).toMatchObject({ material: "SLS", machine: "3d-pcbway" });
    expect(print("Markforged")).toMatchObject({ material: "Onyx", machine: "3d-markforged" });
    expect(print("PA-612 Low")).toMatchObject({ material: "PA612", machine: "3d-bambu" });
    expect(print("PLA High")).toMatchObject({ material: "PLA", machine: "3d-bambu" });
    // The generic rules still work.
    expect(print("Nylon")).toMatchObject({ material: "PA612" });
    expect(print("Onyx")).toMatchObject({ material: "Onyx" });
  });

  it("sets them up on import like a PLA part", () => {
    expect(importSetup("PLA", "PLA Low")).toMatchObject({ material: "PLA", process1: "3d-bambu" });
    expect(importSetup(null, "PA-612 High")).toMatchObject({ material: "PA612", process1: "3d-bambu" });
    expect(importSetup(null, "Markforged")).toMatchObject({ material: "Onyx", process1: "3d-markforged" });
    expect(importSetup(null, "Nylon SLS")).toMatchObject({ material: "SLS", process1: "3d-pcbway" });
    expect(importSetup("Aluminum - 6061", "Aluminum - 6061")).toBeUndefined();
  });

  it("tags High / Low while the part's material is still the base one", () => {
    expect(printInfill("PLA High")).toBe("High");
    expect(printInfill("Markforged")).toBeUndefined();
    expect(partInfill("PA-612 Low", "PA612")).toBe("Low");
    expect(partInfill("PA-612 Low", "Bambu PA-612 Black")).toBe("Low");
    expect(partInfill("PLA High", null)).toBe("High");
    expect(partInfill("PLA High", "Bambu PLA – Black filament")).toBe("High");
    // Changed to another material by a member: no tag.
    expect(partInfill("PLA High", "PETG")).toBeUndefined();
    expect(partInfill("Nylon SLS", "SLS")).toBeUndefined();
  });

  it("colours them as their base material", () => {
    for (const n of ["PLA High", "PA-612 Low", "Markforged", "Nylon SLS"]) expect(materialColorGroup(null, n)).toBe("3D Printed");
  });
});
