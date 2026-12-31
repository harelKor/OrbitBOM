import { describe, expect, it } from "vitest";
import type { PackFile } from "@/db/schema";
import { cameOf, packView, recordZip, sentWith, settled, toSend, withCame, type PartAt, type PartNow } from "./packSent";

const file = (partId: string, more: Partial<PackFile> = {}): PackFile => ({ partId, name: partId, quantity: 10, total: more.quantity ?? 10, version: "V70", shapeSig: "s1", at: "d1", ...more });
const all = (at: PartAt) => () => at;
const now = (more: Partial<PartNow> = {}): PartNow => ({ at: "there", failedAt: null, gone: false, quantity: 10, shapeSig: "s1", version: "V70", ...more });

describe("a factory pack's zip", () => {
  it("waits for 'Sent?' until its parts go", () => {
    const kept = recordZip(null, [file("a"), file("b")], "d1", all("waits"));
    expect(toSend(kept, all("waits"))?.files).toHaveLength(2);
    expect(settled(kept, all("waits"))?.sent).toBeUndefined();
    // Set In Factory by the pack's own status button: it went.
    expect(toSend(kept, all("there"))).toBeNull();
    expect(settled(kept, all("there"))?.sent).toMatchObject({ at: "d1", files: [{ partId: "a" }, { partId: "b" }] });
  });
  it("downloaded again asks only about what the factory doesn't have", () => {
    const sent = sentWith(null, [file("a", { came: 4 }), file("b")], "d1");
    expect(recordZip(sent, [file("a"), file("b")], "d2", all("there")).zip).toBeUndefined();
    // The same shape at a newer version is the same file.
    expect(recordZip(sent, [file("a", { version: "V71" })], "d2", all("there")).zip).toBeUndefined();
    const again = recordZip(sent, [file("a", { version: "V72", shapeSig: "s2" }), file("b"), file("c")], "d2", all("there"));
    expect(again.zip?.files.map((f) => f.partId)).toEqual(["a", "c"]);
    // Its status is In Factory already, which says nothing about the new file.
    expect(toSend(again, all("there"))).not.toBeNull();
    // Taken back to Released: it goes again.
    expect(recordZip(sent, [file("a"), file("b")], "d2", (id) => (id === "a" ? "waits" : "there")).zip?.files.map((f) => f.partId)).toEqual(["a"]);
  });
  it("sent again replaces a part's file; what came counts on for the same shape", () => {
    const sent = { sent: { at: "d1", files: [file("a", { came: 4 }), file("b", { came: 3 }), file("c", { came: 1 })] } };
    const files = sentWith(sent, [file("a", { quantity: 12 }), file("b", { shapeSig: "s2" })], "d2").sent!.files;
    expect(files.map((f) => [f.partId, f.quantity, f.came, f.at])).toEqual([["c", 10, 1, "d1"], ["a", 12, 4, "d2"], ["b", 10, undefined, "d2"]]);
  });
});

describe("a delivery", () => {
  const sent = sentWith(null, [file("a"), file("b", { quantity: 2 })], "d1");
  it("counts what came, a second one on top", () => {
    const first = withCame(sent, new Map([["a", 8]]));
    expect(first.full).toEqual([]);
    const second = withCame(first.sent, new Map([["a", 5], ["b", 2]]));
    expect(second.full).toEqual(["a", "b"]);
    expect(second.sent.sent!.files.map((f) => f.came)).toEqual([10, 2]);
  });
  it("shows parts past the factory as come, however they got there", () => {
    const v = packView(withCame(sent, new Map([["a", 8]])).sent, new Map([["a", now()], ["b", now({ at: "back", quantity: 2 })]]))!;
    expect(cameOf(v)).toEqual({ came: 10, of: 12 });
    expect(v.lines.map((l) => l.there)).toEqual([true, false]);
    // QA failed it, so it left this pack for a new one; one taken out by hand never came.
    const out = (failedAt: string | null) => packView(sent, new Map([["a", now({ at: "out", failedAt })]]))!.lines[0].came;
    expect(out("d2")).toBe(10);
    expect(out(null)).toBe(0);
  });
  it("says what CAD changed since", () => {
    const change = (p: Partial<PartNow>) => packView(sent, new Map([["a", now(p)], ["b", now({ quantity: 2 })]]))!.lines[0].changed;
    expect(change({})).toBeNull();
    expect(change({ version: "V72" })).toBeNull();
    expect(change({ version: "V72", shapeSig: "s2" })).toEqual({ shape: true, now: "V72", quantity: null, gone: false });
    expect(change({ quantity: 12 })).toMatchObject({ shape: false, quantity: 12 });
    // Only the pieces that failed went again: the part's amount is the same.
    expect(packView(sentWith(null, [file("a", { quantity: 3, total: 10 })], "d1"), new Map([["a", now()]]))!.lines[0].changed).toBeNull();
    expect(change({ gone: true })).toMatchObject({ gone: true });
  });
});
