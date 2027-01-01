---
title: Reconcile checkout delivery choices with each new cart quote
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-delivery-rates-22fb
id: l-c491604d
scope: repo
status: active
src: agent
touches:
  - e2e/checkout-save.spec.ts
  - e2e/fake-only.spec.ts
  - e2e/storefront.spec.ts
  - e2e/support.ts
  - "src/app/[country]/[locale]/(checkout)/checkout/[id]/page.tsx"
  - src/components/checkout/checkout-form.tsx
  - src/i18n/en.ts
  - src/lib/actions/checkout.ts
  - src/lib/checkout/input.ts
  - src/lib/data/cart.ts
---

## Decided
- `setCart` runs `deliveryChoice` on every cart it receives, so a lone rate is preselected in the form and the existing flush loop saves it. The kernel never selects a rate itself.
- The flush loop holds the delivery section while the address is unsaved, because the offered rates belong to the saved address.
- A refused rate reloads the cart and drops the shopper's choice, so the shopper picks again from the current offer.
- `e2e/live-run.mjs` seeds the same delivery offer as `e2e/fake-store.mjs` and sets `E2E_DELIVERY_FIXTURE=1`, so one set of rate tests runs on both and skips against an arbitrary live store.

## In the code:
- `src/components/checkout/checkout-form.tsx`
- `src/lib/checkout/input.ts`
- `src/lib/actions/checkout.ts`
- `e2e/live-run.mjs`
- `e2e/support.ts`
