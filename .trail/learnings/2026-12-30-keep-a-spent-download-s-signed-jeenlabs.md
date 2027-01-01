---
title: "Keep a spent download's signed file and switch to pickup when shipping stock runs out"
author: JeenLabs
date: 2026-12-30
branch: cursor/storefront-pickup-and-downloads-22fb
id: l-3dd42796
scope: repo
status: active
src: agent
touches:
  - e2e/fake-only.spec.ts
  - e2e/fake-store.mjs
  - e2e/live-run.mjs
  - e2e/storefront.spec.ts
  - e2e/support.ts
  - sdk/typescript/index.ts
  - src/components/checkout/checkout-form.tsx
  - tests/sdk.test.ts
---

## Decided
- `downloadDigitalLink` keeps the signed file URL for four minutes, under the kernel's five, so a failed file read is retried without another `GET /digital_links/{token}`. The body is read into memory before the response is returned, because a streamed body can fail after the call has already succeeded.
- When saving a shipping address fails with `out_of_stock` and pickup is offered, checkout switches to Pick up in store. Stock held only at pickup locations cannot be reserved for shipping, and the shopper would otherwise see the order as unavailable.
- Switching back to shipping clears a failed pickup save. The address stayed saved, so that failure no longer matches anything on the form and would otherwise block Place order.

## In the code:
- `sdk/typescript/index.ts`
- `src/components/checkout/checkout-form.tsx`
