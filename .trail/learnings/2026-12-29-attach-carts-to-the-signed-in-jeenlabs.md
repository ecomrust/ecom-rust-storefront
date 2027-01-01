---
title: Attach carts to the signed-in customer whenever one is created
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-accounts-22fb
id: l-160313f1
scope: repo
status: active
src: agent
touches:
  - e2e/live-run.mjs
  - e2e/support.ts
  - "src/app/[country]/[locale]/(shop)/layout.tsx"
  - src/components/layout/header.tsx
  - src/i18n/en.ts
  - src/lib/actions/cart.ts
  - src/lib/api/session.ts
  - src/proxy.ts
---

## Decided
- `newCart` in `src/lib/actions/cart.ts` attaches a new cart to the signed-in customer, because the kernel always creates guest carts and an unattached cart's order would miss the order history.
- `attachCart` replaces a guest email on the cart with the account email, so checkout shows the address the order will use.
- Account browser tests give each browser its own `X-Forwarded-For` address, since the kernel allows three registrations a minute per shopper address.

## In the code:
- `src/lib/actions/cart.ts`
- `src/lib/api/session.ts`
- `e2e/support.ts`
