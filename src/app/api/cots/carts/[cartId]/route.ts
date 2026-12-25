import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { fillVendorCart } from "@/lib/cotsCartFill";
import { isUuid } from "@/lib/uuid";

export const maxDuration = 30;

// A saved cart's button: the vendor's cart with the cart's parts in it.
export async function GET(_request: Request, { params }: { params: Promise<{ cartId: string }> }) {
  const member = await getMember();
  if (!member) return new NextResponse("Sign in first.", { status: 401 });
  const { cartId } = await params;
  if (!isUuid(cartId)) return new NextResponse("Unknown cart.", { status: 400 });
  const [cart] = await db.select().from(schema.cotsCarts).where(eq(schema.cotsCarts.id, cartId));
  if (!cart) return new NextResponse("That cart was deleted.", { status: 404 });
  const ids = (await db.select({ id: schema.cotsCartMembers.partId }).from(schema.cotsCartMembers).where(eq(schema.cotsCartMembers.cartId, cartId))).map((r) => r.id);
  return fillVendorCart(ids, cart.vendor);
}
