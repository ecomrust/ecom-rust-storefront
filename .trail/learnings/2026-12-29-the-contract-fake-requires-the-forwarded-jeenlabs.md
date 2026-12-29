---
title: The contract fake requires the forwarded buyer address
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-delivery-rates-22fb
id: l-a9b6e717
scope: repo
status: active
replaces: l-2c6d1404
src: agent
touches:
  - e2e/fake-store.mjs
  - package.json
  - playwright.config.ts
  - e2e/support.ts
---

## Decided
- `playwright.config.ts` sets `ECOM_TRUSTED_PROXY_HOPS=1` for the fake run, and `e2e/fake-store.mjs` refuses Store API calls without `X-Ecom-Buyer-IP`. This catches a dropped `buyerIp` option in `storeClient`, which unit tests of the parsing helper miss.
- `storeApi` in `e2e/support.ts` sends its own buyer address so test-side calls still pass that check.

## In the code:
- `playwright.config.ts`
- `e2e/fake-store.mjs`
- `e2e/support.ts`
