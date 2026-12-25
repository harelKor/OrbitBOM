import { describe, expect, it } from "vitest";
import { searchTutorials, topics } from "@/lib/tutorials/help";

const first = (q: string) => searchTutorials(q)[0]?.item.slug;

describe("Ordering (COTS) tutorials", () => {
  it("answers what members would type", () => {
    expect(first("what does cots mean")).toBe("how-ordering-works");
    expect(first("how does ordering work")).toBe("how-ordering-works");
    expect(first("send parts to the order list")).toBe("send-to-order");
    expect(first("merge two parts into one order")).toBe("send-to-order");
    expect(first("how many to order")).toBe("order-amount");
    expect(first("change the order amount")).toBe("order-amount");
    expect(first("make a cart for wcp")).toBe("vendor-carts");
    expect(first("copy list for whatsapp")).toBe("vendor-carts");
    expect(first("order arrived put it on the shelf")).toBe("track-orders");
    expect(first("mark in route")).toBe("track-orders");
    expect(first("send back wrong part")).toBe("track-orders");
    expect(first("parts with no vendor")).toBe("no-vendor-stock-kinds");
    expect(first("restock screws running low")).toBe("restock-from-inventory");
    expect(first("remove from orders")).toBe("restock-from-inventory");
    expect(first("past orders")).toBe("order-history");
    expect(first("how much did we spend")).toBe("order-history");
  });

  it("puts every Orders page behind the ?", () => {
    expect(topics.forPage("/cots")?.slug).toBe("order-in-four-steps");
    expect(topics.forPage("/cots/released")?.slug).toBe("send-to-order");
    expect(topics.forPage("/cots/order-list")?.slug).toBe("track-orders");
    expect(topics.forPage("/cots/history")?.slug).toBe("order-history");
  });
});
