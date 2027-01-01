---
title: Fake browser runs require the forwarded buyer address
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-delivery-rates-22fb
id: l-2c6d1404
scope: repo
status: active
src: agent
touches:
  - ".env.example"
  - README.md
  - e2e/checkout-save.spec.ts
  - e2e/fake-store.mjs
  - e2e/support.ts
  - package.json
  - src/components/checkout/checkout-form.tsx
---

## Decided
- `npm run e2e` goes through `e2e/run.mjs`, which sets `ECOM_TRUSTED_PROXY_HOPS=1` for the fake run, and `e2e/fake-store.mjs` then refuses Store API calls without `X-Ecom-Buyer-IP`. This catches a dropped `buyerIp` option in `storeClient`, which unit tests of the parsing helper miss.
- `storeApi` in `e2e/support.ts` sends its own buyer address so test-side calls still pass that check.

## In the code:
- `e2e/run.mjs`
- `e2e/fake-store.mjs`
- `e2e/support.ts`
- `package.json`
