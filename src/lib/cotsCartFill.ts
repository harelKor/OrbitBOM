import "server-only";
import { NextResponse } from "next/server";
import { inArray } from "drizzle-orm";
import { BEFORE_IN_ROUTE } from "@/config/cots";
import { db, schema } from "@/db";
import { orderAmount } from "@/lib/cots";
import { cartKind, cartUrl, linkVariant, type CartLine } from "@/lib/cotsCart";
import { shelfOfParts } from "@/lib/data/inventory";
import { shopifyVariantId } from "@/lib/inventory/product";
import { orderStatus } from "@/lib/status";

// Still to buy: the parts not yet bought (In Order List, Seen). In Route ones were ordered
// already, so a cart pressed again after new parts joined it doesn't buy them twice (ORD-12);
// all the parts go in only when none is left to buy.
const BUYING = new Set<string>(BEFORE_IN_ROUTE);

// Sends the browser to a vendor's cart with these parts in it, each as many as are still to order
// (orderAmount: typed on the order pages, else worked out). A saved cart's button and the Orders
// page's "Fill the cart" both use it. A Shopify link with no ?variant= has its product's .json
// read for the variant; those reads run side by side (the store's own servers, not Onshape).
export async function fillVendorCart(ids: string[], vendor: string): Promise<NextResponse> {
  const rows = ids.length ? await db.select().from(schema.parts).where(inArray(schema.parts.id, ids)) : [];
  const all = rows.filter((p) => cartKind(p.cotsLinks[0]?.url));
  const buying = all.filter((p) => BUYING.has(orderStatus(p)));
  const parts = buying.length ? buying : all;
  if (!parts.length) return new NextResponse(`None of these parts has a ${vendor} product link that can go in a cart.`, { status: 400 });

  const { shelf } = await shelfOfParts(parts.filter((p) => p.inventoryItemId));
  const toOrder = (p: (typeof parts)[number]) => orderAmount({ ...p, shelf: shelf.get(p.id) ?? null });
  // Parts the shelf already covers stay out, unless that's all of them.
  const short = parts.filter((p) => toOrder(p) > 0);
  const lines: CartLine[] = await Promise.all(
    (short.length ? short : parts).map(async (p) => {
      const url = p.cotsLinks[0].url;
      const quantity = short.length ? toOrder(p) : Math.max(p.quantity, 1);
      if (cartKind(url) !== "shopify" || linkVariant(url)) return { url, quantity };
      const variantId = await shopifyVariantId(url, p.displayName ?? p.onshapeName).catch(() => null);
      return { url, quantity, variantId };
    }),
  );
  const missing = lines.filter((l) => cartKind(l.url) === "shopify" && !l.variantId && !linkVariant(l.url));
  const href = cartUrl(lines.filter((l) => !missing.includes(l)));
  if (!href) return new NextResponse(`${vendor} didn't answer, so the cart couldn't be filled. Try again in a minute.`, { status: 502 });
  return NextResponse.redirect(href, 303);
}
