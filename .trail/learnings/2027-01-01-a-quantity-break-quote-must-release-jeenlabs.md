---
title: A quantity-break quote must release its cart hold
author: JeenLabs
date: 2027-01-01
branch: cursor/storefront-b2b-22fb
id: l-91e0a65f
scope: repo
status: active
src: agent
touches:
  - e2e/b2b.spec.ts
  - e2e/live-run.mjs
  - "src/app/[country]/[locale]/(checkout)/checkout/[id]/page.tsx"
  - "src/app/[country]/[locale]/(checkout)/order-placed/[id]/page.tsx"
  - src/components/cart/cart-lines.tsx
  - src/components/checkout/checkout-form.tsx
  - src/components/order/lines.tsx
  - src/components/order/order-placed.tsx
  - src/components/products/product-details.tsx
  - src/contexts/cart.tsx
---

## Decided
- The Store catalog returns one price, not the quantity breaks, so a trade product page still quotes breaks by adding the variant to a throwaway company cart. That cart is not the buyer's cart. After the prices are read, the quote sets the line quantity to 0 so the kernel removes the line and releases the stock hold before the page responds.
- Place order saves the purchase-order number currently on the form. A later cart refresh from the address or delivery save must keep an unsaved number, because the kernel cart still has the previous value.
## Tried and ruled out
- Leaving the quote cart open and seeding more stock: a few product views reserved the trade stock, hid the breaks and the catalog minimum, and made the shop show the product out of stock.
- Saving the purchase-order number only at the start of Place order: choosing delivery after typing the number replaced the form cart and cleared the unsaved number, so checkout still asked for it.
## Watch out
- `sqlite3` prints the `busy_timeout` value. A hold query has to read the last output line, and the buyer's own cart hold is separate from the quote.
## In the code
- `src/lib/b2b/access.ts` `quoteBreaks`
- `src/components/checkout/checkout-form.tsx` `submit`
- `e2e/b2b.spec.ts` `tradeCartHold`
