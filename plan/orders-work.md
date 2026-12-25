# Orders as four steps (2026-12-25)

**Status: built on the branch `claude/orbitparts-improvements`, waiting for Harel to try it.** Asked for on
2026-12-25: "improve the whole interface, logic, UI/UX for cad team like for build team, and same for
inventory and order pages".

## Why

`/cots` was three boxes that led to three long lists. Buying one thing went through Released, Send to
order, a pick mode, the Order List, a cart, a status menu and back; a box with a part missing had no
answer but to mark everything In Stock and fix the count by hand.

## What it is

One page, four steps (`?step=`), each with its count; it opens on the first with something in it.

| Step | Holds (`stepOf`, `lib/orders/rows.ts`) | Main button |
| --- | --- | --- |
| New | Released | Buy (Already on the shelf: Use it. Not in Inventory yet: link it first) |
| To buy | In Order List, Seen, by cart or vendor | Fill the cart / Copy the list, then I bought these (asks the date) |
| On the way | In Route, by delivery, late ones first | It's here (counts the box in) |
| Put away | Arrived, not counted in | Count it in |

- **A box with parts missing** (`lib/parts/receive.ts`, `receiveOrders`): what came goes to the shelf, the
  rest is still coming, to buy again, or not needed. `expect` is the amount the member saw: when it changed
  since, nothing is saved, so a box pressed twice isn't counted twice. Undo takes the stock back too.
- After counting, "Put them here" shows each thing's place with its map button.
- **Fill the cart** (`/api/cots/fill`) is the vendor's own cart link, with no cart to make first.
- When it will arrive: what the vendor's past orders usually took (`lib/orders/usual.ts`, the median from
  In Route to arrived). Order History shows it per vendor, with what was spent there.
- The full Released, Order List and Order History pages are unchanged, linked under the steps.

Only who may order (Build, admins) sees the buttons; CAD sees the same steps.
