---
title: Save a chosen saved address through the checkout save loop
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-accounts-22fb
id: l-ec83b6ab
scope: repo
status: active
src: agent
touches:
  - ".env.example"
  - README.md
  - e2e/account.spec.ts
  - e2e/fake-only.spec.ts
  - e2e/storefront.spec.ts
  - e2e/support.ts
  - "src/app/[country]/[locale]/(checkout)/checkout/[id]/page.tsx"
  - "src/app/[country]/[locale]/(shop)/account/page.tsx"
  - src/components/account/shell.tsx
  - src/components/checkout/checkout-form.tsx
---

## Decided
- Choosing a saved address fills the checkout address values, and the save loop sends `shipping_address_id` while those values still match it. This keeps the existing compare-with-cart flushing and Place order checks.
- `placeOrder` attaches a signed-in customer's unattached cart before paying, so the order reaches the account even if attaching at sign-in failed.
- Browser tests of account route errors navigate with links, because a full load of a failing streamed page reports React error 419, which the test fixture treats as a failure.

## In the code:
- `src/components/checkout/checkout-form.tsx`
- `src/lib/actions/checkout.ts`
- `e2e/fake-only.spec.ts`
