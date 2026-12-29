---
title: Keep the browser from restoring checkout radio choices
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-hosted-payment-22fb
id: l-d1f3bbdb
scope: repo
status: active
src: agent
touches:
  - e2e/storefront.spec.ts
  - src/components/checkout/checkout-form.tsx
---

## Decided
- Checkout `Choice` radios set `autoComplete="off"`. After the browser's Back button from a hosted payment page, Chromium restored the checked radio while React state was empty, so the form ignored that choice.

## In the code:
- `src/components/checkout/checkout-form.tsx`
