---
title: Keep the return success copy after the form closes
author: JeenLabs
date: 2026-12-30
branch: cursor/storefront-returns-22fb
id: l-f9d0850a
scope: repo
status: active
src: agent
touches:
  - README.md
  - e2e/account.spec.ts
  - e2e/fake-only.spec.ts
  - e2e/fake-store.mjs
  - e2e/live-run.mjs
  - e2e/support.ts
  - "src/app/[country]/[locale]/(shop)/account/orders/[id]/page.tsx"
  - src/components/cart/quantity.tsx
  - src/components/returns/return-list.tsx
  - src/i18n/en.ts
---

## Decided
- After a customer requests a return, send them back to the order with `returned=1` and render "Return requested. The store will review it." on the returns card.
- Returnable quantity is shipped or returned fulfillment units minus quantities on returns that are not canceled. Request return stays hidden until that quantity is above zero.

## Tried and ruled out
- Leaving the success message in the request form: a full return drops the returnable quantity to zero, so the form unmounts and the message disappears.

## Watch out
- Store `GET /orders/{id}/returns` omits `memo`. Create needs the customer session; a guest cart token is refused.
- Pay later orders must be captured before staff can fulfill them, and only then can the storefront offer a return.

In the code: `src/components/returns/return-form.tsx`, `src/components/returns/return-list.tsx`, `src/lib/returns.ts`, `src/lib/actions/account.ts`.
