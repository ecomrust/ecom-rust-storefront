---
title: Serve downloads through the storefront and read digital-only carts from their requirements
author: JeenLabs
date: 2026-12-30
branch: cursor/storefront-pickup-and-downloads-22fb
id: l-115bd8fa
scope: repo
status: active
src: agent
touches:
  - README.md
  - e2e/fake-only.spec.ts
  - e2e/fake-store.mjs
  - e2e/live-run.mjs
  - e2e/storefront.spec.ts
  - e2e/support.ts
  - next.config.ts
  - sdk/typescript/index.ts
  - sdk/typescript/openapi.json
  - sdk/typescript/types.ts
---

## Decided
- `digitalOnly` needs both a digital-only set of fulfillments and no address or delivery requirement. A mixed cart without an address also holds only its digital fulfillment.
- `/api/downloads/:token` fetches the kernel's signed private file and streams it, because `public_url` may be empty and the browser should not reach the kernel. The SDK never retries the GET that uses a download.
- Download buttons navigate from a click handler. A Next.js `Link` could prefetch the URL and use up a download.
- The `Referrer-Policy` for `/api/downloads/:token` is set in `next.config.ts`, whose headers override a route handler's.
- Choosing a pickup location sends the pickup `delivery_method_id` with it only when one method serves that location, so several methods stay a choice for the shopper.

## In the code:
- `src/lib/checkout/input.ts`
- `src/components/checkout/checkout-form.tsx`
- `src/app/api/downloads/[token]/route.ts`
- `sdk/typescript/index.ts`
- `next.config.ts`
