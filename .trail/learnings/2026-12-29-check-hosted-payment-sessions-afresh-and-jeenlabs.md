---
title: Check hosted payment sessions afresh and complete their carts once
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-hosted-payment-22fb
id: l-9e4daba0
scope: repo
status: active
src: agent
touches:
  - e2e/fake-only.spec.ts
  - e2e/live-run.mjs
  - e2e/support.ts
  - "src/app/[country]/[locale]/(checkout)/confirm-payment/[id]/error.tsx"
  - "src/app/[country]/[locale]/(checkout)/confirm-payment/[id]/loading.tsx"
  - "src/app/[country]/[locale]/(checkout)/confirm-payment/[id]/page.tsx"
  - src/components/checkout/confirm-payment.tsx
  - src/components/layout/error-view.tsx
  - src/lib/actions/checkout.ts
  - tests/checkout-actions.test.ts
---

## Decided
- `confirmPayment` sends a fresh Idempotency-Key on every session completion, because the kernel replays a stored answer and a reused key would keep reporting `processing`. Cart completion keeps the submission key saved in the `ecom_payment` cookie, and Check payment again passes a new one.
- A `pending` session on the return page counts as canceled. Stripe sends both success and cancel to the same URL and leaves a canceled Checkout session open.
- Before paying again, `placeOrder` asks the provider about a stored pending session, so a shopper who paid and used the browser's Back button is sent to confirmation.
- Hosted methods are offered only when `SITE_URL` is set, since the return address must be absolute and match the store's `storefront_url`.

## In the code:
- `src/lib/actions/checkout.ts`
- `src/components/checkout/confirm-payment.tsx`
- `src/lib/api/cookies.ts`
- `src/lib/config.ts`
