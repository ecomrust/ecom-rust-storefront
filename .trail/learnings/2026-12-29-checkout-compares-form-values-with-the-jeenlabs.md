---
title: Checkout compares form values with the kernel cart and images need a listed origin
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-22fb
id: l-ccd7e78b
scope: repo
status: active
replaces: l-dd22f11e
src: agent
touches:
  - src/components/checkout/checkout-form.tsx
  - src/lib/checkout/input.ts
  - src/lib/actions/checkout.ts
  - src/proxy.ts
  - src/lib/config.ts
---

## Decided
- `CheckoutForm` flushes by comparing `valuesRef` with `cartRef` through `unsavedSections`, reads both from refs on every pass, and tracks failures per section, so `placeOrder` only runs once the kernel holds what the form shows. `placeOrder` rechecks those values server-side.
- `placeOrder` sends `${submissionKey}:payment` and `${submissionKey}:complete:${attempt}` because the kernel scopes an Idempotency-Key to the caller across routes and stores 4xx responses under it.
- Completion moves the cart token into the signed `ecom_placed` cookie, and `purchaseToken` also falls back to a completed `ecom_cart`, so Cancel order works after a reload.
- img-src allows the `ECOM_API_URL` origin plus `ECOM_IMAGE_ORIGIN`. Set `ECOM_IMAGE_ORIGIN` when the kernel's `public_url` differs, such as `localhost` images behind a `127.0.0.1` API.
- `CartPage` and the opened cart drawer refresh cart state because the shop layout persists across client navigation.

## Tried and ruled out
- Tracking saves by the last payload sent: a failed update to a saved address left Place order free to submit the old value.
