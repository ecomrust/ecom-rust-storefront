---
title: Send the amount due shown before a hosted payment is taken
author: JeenLabs
date: 2026-12-30
branch: cursor/storefront-gift-cards-22fb
id: l-403654d9
scope: repo
status: active
src: agent
touches:
  - e2e/account.spec.ts
  - e2e/fake-only.spec.ts
  - e2e/fake-store.mjs
  - e2e/live-run.mjs
  - e2e/storefront.spec.ts
  - sdk/typescript/index.ts
  - sdk/typescript/openapi.json
  - sdk/typescript/types.ts
  - "src/app/[country]/[locale]/(checkout)/checkout/[id]/page.tsx"
  - "src/app/[country]/[locale]/(shop)/account/page.tsx"
---

## Decided
- Payment creation, session creation, and cart completion send `expected_amount_due` as the cart total minus gift card and store credit. After a hosted session is paid, the cart shows `amount_due` 0.00, and sending that reloaded value returns `cart_changed`.
- A hosted session amount is compared with that amount due, and completion still passes the cart total as `expected_total`.
- Checkout coverage sums pending and completed payments. A gift card payment alone does not settle a cart that still has an amount due.
- A new address omits the default flags unless the shopper marks it default, so saving a copy of the current default leaves that default in place.

## In the code:
- `src/lib/actions/checkout.ts`
- `src/lib/utils/money.ts`
- `sdk/typescript/index.ts`
- `src/lib/actions/account.ts`
