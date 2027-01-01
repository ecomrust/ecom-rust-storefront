---
title: Forward the shopper address only through configured proxy hops
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-delivery-rates-22fb
id: l-04cbc62c
scope: repo
status: active
src: agent
touches:
  - e2e/fake-store.mjs
  - sdk/typescript/index.ts
  - sdk/typescript/openapi.json
  - sdk/typescript/types.ts
  - src/lib/api/client.ts
  - src/lib/config.ts
  - tests/sdk.test.ts
  - tests/storefront.test.ts
---

## Decided
- `ECOM_TRUSTED_PROXY_HOPS` defaults to 0 and then no buyer address is sent. Next.js keeps a client-supplied `X-Forwarded-For`, so trusting it without a proxy in front would let shoppers pick their own rate-limit bucket.
- `StoreClient` takes a `buyerIp` resolver and calls it on every request, because the storefront shares one client across all incoming requests.
- Zoned IPv6 addresses are dropped, since Node's `isIP` accepts them and the kernel answers 400 `invalid_buyer_ip`.

## In the code:
- `src/lib/api/client.ts`
- `src/lib/config.ts`
- `sdk/typescript/index.ts`
