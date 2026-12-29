---
title: Use neutral copy when a checkout service is unavailable
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-accounts-22fb
id: l-bb5a62df
scope: repo
status: active
replaces: l-5819bc43
src: agent
touches:
  - e2e/fake-only.spec.ts
  - src/i18n/en.ts
  - src/lib/actions/checkout.ts
  - tests/checkout-actions.test.ts
  - src/lib/config.ts
---

## Decided
- `confirmPayment` checks the `?session=` id first and, when that session is missing or unpaid, checks the one in the `ecom_payment` cookie. A stale or forged URL id otherwise hid a payment the shopper had made.
- `ECOM_DEV_PAYMENT_ORIGIN` accepts only loopback hosts. Browser tests run `next start`, so a `NODE_ENV` check would break them.
- `provider_unavailable` keeps its kernel code and gets neutral checkout copy. Payment calls also recalculate tax, so the storefront cannot tell which service failed.

## Tried and ruled out
- Renaming the code to `payment_provider_unavailable` on payment calls: a tax outage inside those calls was blamed on the payment provider.

## In the code:
- `src/lib/actions/checkout.ts`
- `src/lib/config.ts`
- `src/i18n/en.ts`
