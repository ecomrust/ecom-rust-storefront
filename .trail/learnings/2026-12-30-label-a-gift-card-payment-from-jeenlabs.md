---
title: Label a gift card payment from the order totals
author: JeenLabs
date: 2026-12-30
branch: cursor/storefront-gift-cards-22fb
id: l-e038b782
scope: repo
status: active
src: agent
touches:
  - e2e/account.spec.ts
  - e2e/fake-store.mjs
  - e2e/storefront.spec.ts
  - "src/app/[country]/[locale]/(shop)/account/orders/[id]/page.tsx"
  - src/components/order/order-placed.tsx
  - src/i18n/en.ts
---

## Decided
- Confirmation and account order detail relabel the stored-value payment Gift card when `gift_card_total` is above zero. The kernel names its hidden stored-value method Store credit for both gift cards and store credit, and the payment row carries only that method name.
- The same payment stays Store credit when `store_credit_total` is above zero. Gift cards and store credit cannot share an order, so one stored-value row is enough.

## Tried and ruled out
- Matching only the method name Store credit: a gift card payment then reads Store credit beside Gift card applied.
- Asking the payment row for a provider: the storefront payment JSON has the method id and name only.

## Watch out
- The contract fake must put a Store credit payment on a store credit order, the same way it already does for a gift card. Otherwise the order payment list shows only the remaining method.

In the code: `src/components/order/payment-label.ts`, `src/components/order/order-placed.tsx`, `src/app/[country]/[locale]/(shop)/account/orders/[id]/page.tsx`, `e2e/fake-store.mjs`.
