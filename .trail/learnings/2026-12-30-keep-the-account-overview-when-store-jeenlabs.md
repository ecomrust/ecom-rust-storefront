---
title: Keep the account overview when store credit fails to load
author: JeenLabs
date: 2026-12-30
branch: cursor/storefront-gift-cards-22fb
id: l-bd29a165
scope: repo
status: active
src: agent
touches:
  - e2e/fake-only.spec.ts
  - "src/app/[country]/[locale]/(shop)/account/page.tsx"
---

## Decided
- The account overview loads store credit apart from orders and addresses. A store credit read failure shows the store credit error on that section and leaves the profile, recent order, and default address visible.

## In the code:
- `src/app/[country]/[locale]/(shop)/account/page.tsx`
- `e2e/fake-only.spec.ts`
