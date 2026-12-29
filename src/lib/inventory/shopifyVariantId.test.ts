import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// The store's answer, without the web.
let answer = "";
vi.mock("node:https", () => {
  const get = (_url: URL, _opts: object, done: (res: unknown) => void) => {
    queueMicrotask(() => done(Object.assign(Readable.from([Buffer.from(answer)]), { statusCode: 200, headers: { "content-type": "application/json" } })));
    return { on: () => {}, destroy: () => {} };
  };
  return { get, default: { get } };
});

const { shopifyVariantId } = await import("./product");
const store = (variants: { id: number; title: string }[]) => {
  answer = JSON.stringify({ product: { title: "Flanged Bearing", options: [{ name: "Bore" }], images: [], variants: variants.map((v) => ({ ...v, option1: v.title, sku: "", price: "5" })) } });
};
const url = "https://wcproducts.com/products/flanged-bearing";

describe("shopifyVariantId", () => {
  it("a product with no options has one thing to buy", async () => {
    store([{ id: 11, title: "Default Title" }]);
    expect(await shopifyVariantId(url, "Bearing")).toBe("11");
  });
  it("never guesses between sizes, and takes the one the name says", async () => {
    store([{ id: 1, title: `1/2" Hex` }, { id: 2, title: `3/8" Hex` }, { id: 3, title: "8mm Round" }]);
    expect(await shopifyVariantId(url, "Flanged bearing")).toBeNull();
    expect(await shopifyVariantId(url, `Bearing 3/8" Hex`)).toBe("2");
  });
});
