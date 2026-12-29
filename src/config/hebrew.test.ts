import { describe, expect, it } from "vitest";
import { createTranslator, listProblems, stripIsolates } from "@/lib/hebrew/translate";
import { HEBREW } from "./hebrew";

// Hebrew mode's word list (plan/hebrew-mode.md): every value filled in and every {placeholder} of
// the English kept in the Hebrew. Duplicate keys fail the typecheck. Missing words are not a
// failure (`npm run hebrew:missing` lists them).
describe("Hebrew word list", () => {
  it("has no empty values or lost placeholders", () => {
    expect(listProblems(HEBREW)).toEqual([]);
  });

  it("says a batch's labels and questions, the material kept as it is", () => {
    const t = createTranslator(HEBREW);
    const say = (s: string) => stripIsolates(t(s) ?? "");
    expect(say("Delete the Laser 6061-T6 3mm Plate batch?")).toBe("למחוק את הקבוצה Laser 6061-T6 3mm Plate?");
    expect(say("Download the pack")).toBe("הורדת החבילה");
    expect(say("Download the Zivudim pack's 3 files")).toBe("הורדת 3 הקבצים של החבילה Zivudim");
  });
});
