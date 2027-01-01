---
title: Load gift cards and store credit separately on the balances page
author: JeenLabs
date: 2026-12-30
branch: cursor/storefront-gift-cards-22fb
id: l-16a03d1c
scope: repo
status: active
src: agent
touches:
  - e2e/fake-only.spec.ts
  - e2e/fake-store.mjs
  - "src/app/[country]/[locale]/(shop)/account/gift-cards/error.tsx"
  - "src/app/[country]/[locale]/(shop)/account/gift-cards/loading.tsx"
  - "src/app/[country]/[locale]/(shop)/account/gift-cards/page.tsx"
---

## Decided
- Gift cards and store credit load as separate reads. A failure on one list shows that list's own loading and error copy, so a store credit outage is not described as a gift card failure.
- The route loading state names both lists, and the page error fallback names both error strings.

## In the code:
- `src/app/[country]/[locale]/(shop)/account/gift-cards/page.tsx`
- `src/app/[country]/[locale]/(shop)/account/gift-cards/loading.tsx`
- `src/app/[country]/[locale]/(shop)/account/gift-cards/error.tsx`
- `e2e/fake-only.spec.ts`
