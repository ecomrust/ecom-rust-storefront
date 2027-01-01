---
title: Fall back to the stored payment session when the return URL names another
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-hosted-payment-22fb
id: l-5819bc43
scope: repo
status: active
src: agent
touches:
  - ".env.example"
  - README.md
  - e2e/fake-only.spec.ts
  - e2e/fake-store.mjs
  - e2e/live-run.mjs
  - e2e/storefront.spec.ts
  - e2e/support.ts
  - "src/app/[country]/[locale]/(checkout)/checkout/[id]/page.tsx"
  - "src/app/[country]/[locale]/(checkout)/confirm-payment/[id]/page.tsx"
  - src/components/checkout/checkout-form.tsx
---

## Decided
- `confirmPayment` checks the `?session=` id first and, when that session is missing or unpaid, checks the one in the `ecom_payment` cookie. A stale or forged URL id otherwise hid a payment the shopper had made.
- `ECOM_DEV_PAYMENT_ORIGIN` accepts only loopback hosts. Browser tests run `next start`, so a `NODE_ENV` check would break them.
- Payment calls report `provider_unavailable` as `payment_provider_unavailable`, because tax outages use the same kernel code.

## In the code:
- `src/lib/actions/checkout.ts`
- `src/lib/config.ts`
