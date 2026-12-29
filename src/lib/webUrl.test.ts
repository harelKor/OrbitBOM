import { expect, it } from "vitest";
import { partChangesSchema } from "@/lib/parts/changesSchema";
import { webUrl } from "./webUrl";

it("takes http and https links only", () => {
  for (const ok of ["https://wcproducts.com/products/x?variant=1", "http://a.co/b"]) expect(webUrl().safeParse(ok).success).toBe(true);
  for (const no of ["javascript:alert(1)", "data:text/html,x", "file:///c:/x", "just words"]) expect(webUrl().safeParse(no).success).toBe(false);
  expect(webUrl("A product link must be a web link.").safeParse("x:y").error?.issues[0].message).toBe("A product link must be a web link.");
});

it("a part's drawing link is one too", () => {
  expect(partChangesSchema.safeParse({ drawingUrl: "https://cad.onshape.com/documents/1" }).success).toBe(true);
  expect(partChangesSchema.safeParse({ drawingUrl: null }).success).toBe(true);
  expect(partChangesSchema.safeParse({ drawingUrl: "javascript:alert(1)" }).success).toBe(false);
});
