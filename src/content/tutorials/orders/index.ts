import type { Tutorial } from "@/lib/tutorials/types";
import howOrderingWorks from "./how-ordering-works";
import noVendorStockKinds from "./no-vendor-stock-kinds";
import orderAmount from "./order-amount";
import orderInFourSteps from "./order-in-four-steps";
import orderHistory from "./order-history";
import restockFromInventory from "./restock-from-inventory";
import sendToOrder from "./send-to-order";
import trackOrders from "./track-orders";
import vendorCarts from "./vendor-carts";

// This category's tutorials, in reading order. One file per tutorial beside this one.
export const tutorials: Tutorial[] = [orderInFourSteps, howOrderingWorks, sendToOrder, orderAmount, vendorCarts, trackOrders, noVendorStockKinds, restockFromInventory, orderHistory];
