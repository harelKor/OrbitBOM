import { describe, expect, it } from "vitest";
import { leftOutPage } from "./cotsCartPage";

describe("leftOutPage", () => {
  const left = [{ name: `Bearing <b>"8"</b>`, amount: 4, url: "https://store.test/products/bearing?a=1&b=2", why: "size" as const }];
  it("names each part left out, how many, and opens the cart with the rest", () => {
    const html = leftOutPage("WCP", left, { href: "https://store.test/cart/1:2,3:4", count: 7 });
    expect(html).toContain("1 of 8 parts can't go in the cart by itself");
    expect(html).toContain("× 4");
    expect(html).toContain(`href="https://store.test/cart/1:2,3:4"`);
    expect(html).toContain("the other 7");
  });
  it("writes names as text and links only to web pages", () => {
    const html = leftOutPage("WCP", [...left, { name: "Odd", amount: 1, url: "javascript:alert(1)", why: "link" }], null);
    expect(html).not.toContain("<b>\"8\"</b>");
    expect(html).toContain("?a=1&#38;b=2");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain(`class="go"`);
  });
});
