---
title: "Run coupon writes through the owner's cart save queue"
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-coupons-and-totals-22fb
id: l-668f238e
scope: repo
status: active
src: agent
touches:
  - README.md
  - e2e/checkout-save.spec.ts
  - e2e/fake-only.spec.ts
  - e2e/fake-store.mjs
  - e2e/live-run.mjs
  - e2e/storefront.spec.ts
  - e2e/support.ts
  - sdk/typescript/index.ts
  - src/components/cart/cart-page.tsx
  - src/components/checkout/checkout-form.tsx
---

## Decided
- `DiscountCodes` takes a `write` callback from `CheckoutForm` or `CartProvider`, so a coupon change waits behind pending saves and its cart response cannot be overwritten by an older one. On checkout the callback flushes the form first, because a code is judged against the saved address and delivery.
- After a network failure or a code conflict, the owner reloads the cart, since the kernel may already hold a different cart. If that reload fails, Place order and Check out stay disabled.
- Checkout shows "Nothing to pay for this order." only when `amount_due` is zero and no pending or completed payment covers the cart, because a resumed payment also leaves `amount_due` at zero.
- The browser test fixtures tax only Texas addresses, so the other tests keep their untaxed totals.

## In the code:
- `src/components/cart/discount-codes.tsx`
- `src/components/checkout/checkout-form.tsx`
- `src/contexts/cart.tsx`
- `src/lib/actions/checkout.ts`
- `e2e/live-run.mjs`
- `e2e/fake-store.mjs`
