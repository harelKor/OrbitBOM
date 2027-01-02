import { describe, expect, it } from "vitest";
import { closest, correctQuery, matchesSearch, searchAlternatives, toEnglishQuery, searchRank } from "./searchWords";

describe("matchesSearch", () => {
  it("finds English names from Hebrew words and back", () => {
    expect(matchesSearch("Bearing 8×16×5mm", "מיסב")).toBe(true);
    expect(matchesSearch("20DP 18T 1/2\" Hex Gear", "גג\"ש 18t")).toBe(true);
    expect(matchesSearch("Polycarbonate 3mm", "פולי")).toBe(true);
    expect(matchesSearch("HTD 18T 9mm Pulley", "פולי 18t")).toBe(true);
    expect(matchesSearch("Wood screw 15mm (ברגי עץ)", "screw")).toBe(true);
    expect(matchesSearch("20DP 30T 1/2\" Hex Gear", "גגשים")).toBe(true);
    expect(matchesSearch("Rivet 5×10mm (ניטים)", "rivet 5×10")).toBe(true);
  });
  it("reads fastener sizes one way and heads in both languages (audit, 2026-11-20)", () => {
    const vendor = "Socket button head screw M5x0.8 x 35";
    for (const q of ["M5x35", "M5×35", "M5 x 35", "m5x0.8x35", "M5x35 כיפה"]) expect(matchesSearch(vendor, q)).toBe(true);
    expect(matchesSearch("M5×35 כיפה", "button head M5x35")).toBe(true);
    expect(matchesSearch("M5×20 גלילי", "socket head m5x20")).toBe(true);
    expect(matchesSearch("Hex socket head cap screw M5x0.8 x 20", "גלילי M5x20")).toBe(true);
    expect(matchesSearch(vendor, "M5x30")).toBe(false);
    expect(matchesSearch("M5×20 גלילי", "button head")).toBe(false);
  });
  it("still needs every word", () => {
    expect(matchesSearch("Bearing 8×16×5mm", "מיסב 6×12")).toBe(false);
    expect(matchesSearch("Drill bit 5mm", "מברז")).toBe(false);
  });
  it("keeps the typed word itself", () => {
    expect(searchAlternatives("kraken")).toEqual(["kraken"]);
  });
});

describe("correctQuery", () => {
  const shelf = ["R4 bearing", "Flanged bearing 1/2 hex", "Sprocket 22T", "Belt 5mm HTD", "1690-26-501"];
  it("fixes a letter missed, changed or swapped", () => {
    expect(correctQuery("bering", shelf)).toBe("bearing");
    expect(correctQuery("sprokcet", shelf)).toBe("sprocket");
    expect(correctQuery("hex bering", shelf)).toBe("hex bearing");
  });
  it("leaves numbers, short words, known words and far-off words alone", () => {
    expect(correctQuery("1690-26-502", shelf)).toBeNull();
    expect(correctQuery("bet", shelf)).toBeNull();
    expect(correctQuery("bearing", shelf)).toBeNull();
    expect(correctQuery("gyroscope", shelf)).toBeNull();
  });
});

describe("toEnglishQuery", () => {
  it("turns Hebrew shop words into English", () => {
    const cases: [string, string][] = [
      ["דבק מהיר סמיך", "ca glue thick"],
      ["אפוקסי 5 דקות", "epoxy 5 minute"],
      ["איזולירבנד", "electrical tape"],
      ["סופיות 16AWG", "ferrule 16awg"],
      ["נעל כבל", "ring terminal"],
      ["אזיקונים", "zip tie"],
      ["מפתח אלן 4", "hex key 4"],
      ["מקדח 4.2", "drill 4.2"],
      ["מברז M5", "tap m5"],
      ["כרסום פלוט אחד", "end mill single flute"],
      ["כבל 12AWG", "wire 12awg"],
    ];
    for (const [he, en] of cases) expect(toEnglishQuery(he)).toBe(en);
  });
  it("leaves English alone and gives up on unknown Hebrew", () => {
    expect(toEnglishQuery("kraken x60")).toBeNull();
    expect(toEnglishQuery("שלום עולם")).toBeNull();
  });
});

describe("matching anywhere in the name", () => {
  it("finds words in the middle or end, ignoring spaces, dashes and dots", () => {
    expect(matchesSearch("Bearing block", "block")).toBe(true);
    expect(matchesSearch("Side plate", "sideplate")).toBe(true);
    expect(matchesSearch("1691-26-501-01A", "26501")).toBe(true);
    expect(matchesSearch("1691-26-501-01A", "501 01a")).toBe(true);
    expect(matchesSearch("Side plate", "side pl")).toBe(true);
    expect(matchesSearch("Side plate", "gusset")).toBe(false);
  });

  it("ranks a name that starts with the query first", () => {
    expect(searchRank("Spacer 10mm", "spa")).toBe(3);
    expect(searchRank("Shaft spacer", "spa")).toBe(2);
    expect(searchRank("Hexspacer", "spa")).toBe(1);
    expect(searchRank("Shaft", "spa")).toBe(0);
  });
});

// Harel, 2027-01-02: "understand items based on different wording / order, like google".
describe("other ways to say it", () => {
  const yes: [string, string][] = [
    ["HTD 5mm Belt 9mm wide", "9 mm belt htd"],
    ["20DP 18T 1/2\" Hex Gear", "gear 18 tooth"],
    ["20DP 18T 1/2\" Hex Gear", "גלגל שיניים 18 שיניים"],
    ["20DP 18T 1/2\" Hex Gear", "hex gear 1/2 inch"],
    ["20DP 18T 1/2\" Hex Gear", "gears .5"],
    ["Shaft 0.375 steel", "3/8 shaft"],
    ["Kraken X60", "קראקן"],
    ["Kraken X60", "x60 קראקן"],
    ["Motor Falcon 500", "המנוע פלקון"],
    ["Flat screwdriver", "מברג"],
    ["Battery charger", "chargers for batteries"],
    ["Flanged bearing 1/2 hex", "bearings with hex"],
    ["Plate 3mm", "פלטה 3 מ\"מ"],
  ];
  for (const [text, q] of yes) it(`${q} → ${text}`, () => expect(matchesSearch(text, q)).toBe(true));
  const no: [string, string][] = [
    ["20DP 18T 1/2\" Hex Gear", "gear 20 tooth"],
    ["Kraken X60", "קרקע"],
    ["Plate A", "plate b"],
    ["Shaft 1/2", "shaft 3/8"],
  ];
  for (const [text, q] of no) it(`${q} ≠ ${text}`, () => expect(matchesSearch(text, q)).toBe(false));

  it("reads a keyboard left in the other language", () => {
    const shelf = ["Flanged bearing", "Belt"];
    expect(correctQuery("נקשרןמע", shelf)).toBe("bearing");
    expect(correctQuery("nhxc", shelf)).toBe("מיסב");
    expect(correctQuery("nbug", shelf)).toBeNull();
  });
  it("offers the closest when nothing has it all, and never for one word", () => {
    const shelf = ["Bearing 8x16x5", "Bearing 6x12x4", "Gear 18T hex", "Gear 20T"];
    expect(closest(shelf, (s) => s, "bearing 10x26x8")).toEqual(["Bearing 8x16x5", "Bearing 6x12x4"]);
    expect(closest(shelf, (s) => s, "hex gear 24t")).toEqual(["Gear 18T hex"]);
    expect(closest(shelf, (s) => s, "gyroscope")).toEqual([]);
  });
  it("puts the exact size first", () => {
    expect(searchRank("Belt 5mm", "belt 5mm")).toBeGreaterThan(searchRank("Belt 25mm", "belt 5mm"));
  });
});
