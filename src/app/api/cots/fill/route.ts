import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { fillVendorCart } from "@/lib/cotsCartFill";
import { isUuid } from "@/lib/uuid";

export const maxDuration = 30;

// Orders → To buy's "Fill the cart": the ticked parts of one vendor in that vendor's cart, with no
// cart saved here first. ?ids=<part>,<part>&vendor=<site> (the name only for the messages).
export async function GET(request: Request) {
  const member = await getMember();
  if (!member) return new NextResponse("Sign in first.", { status: 401 });
  const q = new URL(request.url).searchParams;
  const ids = [...new Set((q.get("ids") ?? "").split(",").filter(Boolean))];
  if (!ids.length || ids.length > 300 || !ids.every(isUuid)) return new NextResponse("Unknown parts.", { status: 400 });
  return fillVendorCart(ids, (q.get("vendor") ?? "The store").slice(0, 80));
}
