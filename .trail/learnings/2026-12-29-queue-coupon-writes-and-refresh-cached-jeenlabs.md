---
title: Queue coupon writes and refresh cached pages only after successful cart calls
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-coupons-and-totals-22fb
id: l-61e99dd9
scope: repo
status: active
replaces: l-05c62fdc
src: agent
touches:
  - e2e/checkout-save.spec.ts
  - e2e/fake-only.spec.ts
  - e2e/fake-store.mjs
  - src/components/cart/discount-codes.tsx
  - src/lib/actions/checkout.ts
  - tests/checkout-actions.test.ts
  - src/components/checkout/checkout-form.tsx
  - src/contexts/cart.tsx
  - src/lib/checkout/codes.ts
  - sdk/typescript/index.ts
---

## Decided
- `DiscountCodes` takes a `write` callback from `CheckoutForm` or `CartProvider`, so a coupon change waits behind pending saves and its cart response cannot be overwritten by an older one. On checkout the callback flushes the form first, because a code is judged against the saved address and delivery.
- Every checkout cart action calls `revalidatePath` for the region layout after a successful kernel call. `CartPage` seeds its state from the server-rendered copy, and without this the browser's Back button shows the cart from before the change. After a failed code write or placement, the follow-up `reloadCheckout` does the refresh once it succeeds.
- After a failed coupon write the owner reloads the cart unless the kernel refused the code before saving it. The kernel stores the change and then recalculates totals, so a tax or concurrency error can follow a saved change. If that reload fails, Place order and Check out stay disabled.
- Focus returns to the code field only when it was lost or is still in the code area, so a finished apply does not take over another field the shopper is typing in.
- A coupon code of `.` or `..` is removed with a leading space in the path. A bare dot segment resolves to another route, and the kernel trims codes.
- Checkout shows "Nothing to pay for this order." only when `amount_due` is zero and no pending or completed payment covers the cart, because a resumed payment also leaves `amount_due` at zero.
- The browser test fixtures tax only Texas addresses, so the other tests keep their untaxed totals. Kernel outages are simulated in the fake store, since aborting a request in the browser never runs the server action.

## Tried and ruled out
- Revalidating after failed kernel calls: during an outage the re-rendered page failed too and replaced the checkout form, losing the shopper's input.

## In the code:
- `src/components/cart/discount-codes.tsx`
- `src/components/checkout/checkout-form.tsx`
- `src/contexts/cart.tsx`
- `src/lib/actions/checkout.ts`
- `src/lib/checkout/codes.ts`
- `sdk/typescript/index.ts`
- `e2e/live-run.mjs`
- `e2e/fake-store.mjs`
- `e2e/fake-only.spec.ts`
