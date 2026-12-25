import { OrdersWork } from "@/components/cots/work/OrdersWork";
import { MarkSeen } from "@/components/shell/Arrivals";
import { requireMember } from "@/lib/auth";
import { listCotsCarts } from "@/lib/data/cotsCarts";
import { listCotsParts } from "@/lib/data/parts";
import { stepOf } from "@/lib/orders/rows";

// Orders: what the team buys, as four steps (plan/orders-work.md). The full Released, Order List
// and Order History pages are linked under them.
export default async function CotsPage() {
  await requireMember();
  const [{ parts }, carts] = await Promise.all([listCotsParts(), listCotsCarts()]);
  return (
    <>
      <MarkSeen page="cots:released" />
      <MarkSeen page="cots:order" />
      {/* Parts not being ordered stay on the server. */}
      <OrdersWork parts={parts.filter((p) => stepOf(p))} carts={carts} />
    </>
  );
}
