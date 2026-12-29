---
title: Derive checkout idempotency keys per step and keep the order token in a placed cookie
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-22fb
id: l-dd22f11e
scope: repo
status: active
src: agent
touches:
  - src/lib/actions/checkout.ts
  - src/lib/api/cookies.ts
  - src/lib/data/cart.ts
  - src/proxy.ts
  - src/components/cart/cart-page.tsx
---

## Decided
- `placeOrder` sends `${submissionKey}:payment` and `${submissionKey}:complete:${attempt}` because the kernel scopes an Idempotency-Key to the caller across routes and stores 4xx responses under it. The checkout form drops its key after a definite failure.
- Completion moves the cart token into the signed `ecom_placed` cookie, and `purchaseToken` also falls back to a completed `ecom_cart`, so Cancel order works after a reload.
- The CSP in `src/proxy.ts` allows any http or https image because product image URLs use the kernel's `public_url`, which can differ from `ECOM_API_URL`.
- `CartPage` seeds the cart context from its own read because the shop layout persists across client navigation and would otherwise show a stale cart.

## Tried and ruled out
- Pinning img-src to `ECOM_API_URL`: the kernel returned `localhost` image URLs for a `127.0.0.1` API origin, so the images were blocked.
