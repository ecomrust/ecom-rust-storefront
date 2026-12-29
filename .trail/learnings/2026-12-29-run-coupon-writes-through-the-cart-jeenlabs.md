---
title: Run coupon writes through the cart save queue and refresh cached pages
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-coupons-and-totals-22fb
id: l-05c62fdc
scope: repo
status: active
replaces: l-668f238e
src: agent
touches:
  - e2e/fake-only.spec.ts
  - e2e/fake-store.mjs
  - e2e/live-run.mjs
  - e2e/storefront.spec.ts
  - sdk/typescript/index.ts
  - src/components/cart/discount-codes.tsx
  - src/components/checkout/checkout-form.tsx
  - src/contexts/cart.tsx
  - src/i18n/en.ts
  - src/lib/actions/checkout.ts
---

## Decided
- `DiscountCodes` takes a `write` callback from `CheckoutForm` or `CartProvider`, so a coupon change waits behind pending saves and its cart response cannot be overwritten by an older one. On checkout the callback flushes the form first, because a code is judged against the saved address and delivery.
- Every checkout cart action calls `revalidatePath` for the region layout. `CartPage` seeds its state from the server-rendered copy, and without this the browser's Back button shows the cart from before the change.
- After a failed coupon write the owner reloads the cart unless the kernel refused the code before saving it. The kernel stores the change and then recalculates totals, so a tax or concurrency error can follow a saved change. If that reload fails, Place order and Check out stay disabled.
- A coupon code of `.` or `..` is removed with a leading space in the path. A bare dot segment resolves to another route, and the kernel trims codes.
- Checkout shows "Nothing to pay for this order." only when `amount_due` is zero and no pending or completed payment covers the cart, because a resumed payment also leaves `amount_due` at zero.
- The browser test fixtures tax only Texas addresses, so the other tests keep their untaxed totals.

## In the code:
- `src/components/cart/discount-codes.tsx`
- `src/components/checkout/checkout-form.tsx`
- `src/contexts/cart.tsx`
- `src/lib/actions/checkout.ts`
- `src/lib/checkout/codes.ts`
- `sdk/typescript/index.ts`
- `e2e/live-run.mjs`
- `e2e/fake-store.mjs`
