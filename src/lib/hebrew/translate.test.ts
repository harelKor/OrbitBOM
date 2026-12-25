import { describe, expect, it } from "vitest";
import { createTranslator, listProblems, stripIsolates } from "./translate";

const raw = createTranslator({
  exact: { Save: "שמור", Add: "הוסף", "Not Started": "לא התחיל", Name: "שם" },
  patterns: { "{n} parts": "{n} חלקים", "1 part": "חלק אחד", "Moved {x} to {t}": "{x} הועבר ל{t}", "{x} of {y}": "{x} מתוך {y}", "Only for {x}": "רק עבור {x}" },
});

// What it says; the reading-order marks around kept names have their own test.
const t = (s: string) => {
  const out = raw(s);
  return out == null ? null : stripIsolates(out);
};

describe("Hebrew mode matcher", () => {
  it("translates whole phrases and keeps the spaces around them", () => {
    expect(t("Save")).toBe("שמור");
    expect(t("  Save ")).toBe("  שמור ");
    expect(t("save")).toBe("שמור");
  });

  it("matches through symbols around a phrase", () => {
    expect(t("+ Add")).toBe("+ הוסף");
    expect(t("Name:")).toBe("שם:");
    expect(t("Save…")).toBe("שמור…");
  });

  it("leaves text the list doesn't name alone (team data)", () => {
    expect(t("Spacer plate")).toBeNull();
    expect(t("Save the robot")).toBeNull();
    expect(t("1690-26-421-01")).toBeNull();
    expect(t("42")).toBeNull();
  });

  it("fills patterns: numbers, kept text and looked-up text", () => {
    expect(t("12 parts")).toBe("12 חלקים");
    expect(t("1 part")).toBe("חלק אחד");
    expect(t("Moved Spacer to Not Started")).toBe("Spacer הועבר ללא התחיל");
    expect(t("Moved Spacer to Nowhere")).toBeNull();
    expect(t("3 of 7")).toBe("3 מתוך 7");
    expect(t("parts")).toBeNull();
    // A list at the end keeps its commas; one at the start can't swallow a sentence.
    expect(t("Only for Electrical, Computers & Devices")).toBe("רק עבור Electrical, Computers & Devices");
    expect(t("Spacer, plate of 4")).toBeNull();
    // Kept text that reads as a sentence isn't a name.
    expect(t("Only for the robot")).toBeNull();
  });

  it("translates pieces joined with a dot, keeping the names", () => {
    expect(t("Save · Spacer plate")).toBe("שמור · Spacer plate");
    expect(t("Spacer · plate")).toBeNull();
  });

  it("keeps a code or name in its own reading order", () => {
    expect(raw("Only for 6061-T6 3mm Plate")).toBe("רק עבור \u20686061-T6 3mm Plate\u2069");
    expect(raw("Save · 6061-T6")).toBe("שמור · \u20686061-T6\u2069");
    expect(raw("12 parts")).toBe("12 חלקים");
  });

  it("strips the reading-order marks it adds", () => {
    expect(stripIsolates("⁧שמור⁩")).toBe("שמור");
  });

  it("checks a list", () => {
    expect(listProblems({ exact: { Save: "" }, patterns: { "{n} parts": "חלקים", "No number": "x" } })).toEqual([
      'exact: "Save" has no Hebrew',
      'patterns: "{n} parts" → "חלקים" placeholders differ',
      'patterns: "No number" has no placeholder (belongs in exact)',
    ]);
  });
});
