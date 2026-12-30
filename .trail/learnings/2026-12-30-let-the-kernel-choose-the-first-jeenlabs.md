---
title: Let the kernel choose the first default address
author: JeenLabs
date: 2026-12-30
branch: cursor/revoked-session-checkout-22fb
id: l-44a59d22
scope: repo
status: active
src: agent
touches:
  - e2e/account.spec.ts
  - e2e/fake-only.spec.ts
  - "src/app/[country]/[locale]/(checkout)/checkout/[id]/page.tsx"
  - "src/app/[country]/[locale]/(checkout)/confirm-payment/[id]/page.tsx"
  - src/components/account/address-book.tsx
  - src/lib/data/cart.ts
---

## Decided
- A new address form sends `is_default` only when the shopper ticks it. The address list can still look empty right after a save, and forcing the flag then replaced the real default. The kernel already makes the first saved address the default.
- Checkout and the payment return page share `checkoutCart`, so both explain a revoked but unexpired session.

## In the code:
- `src/components/account/address-book.tsx`
- `src/lib/data/cart.ts`
