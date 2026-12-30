---
title: Explain an ended session on the checkout page it closed
author: JeenLabs
date: 2026-12-30
branch: cursor/revoked-session-checkout-22fb
id: l-ac1aa9ee
scope: repo
status: active
src: agent
touches:
  - e2e/fake-only.spec.ts
  - "src/app/[country]/[locale]/(checkout)/checkout/[id]/page.tsx"
  - "src/app/[country]/[locale]/(checkout)/confirm-payment/[id]/page.tsx"
  - src/components/checkout/checkout-form.tsx
  - src/lib/actions/account.ts
  - src/lib/actions/cart.ts
  - src/lib/api/cookies.ts
  - src/lib/api/session.ts
  - src/proxy.ts
  - tests/session.test.ts
---

## Decided
- When a refresh is refused, `endedSession` stores the closed cart's id in a short-lived `ecom_ended` cookie, and checkout shows the session-ended message for that cart. Clearing cookies in a Server Action makes Next.js re-render the page, which otherwise replaced the message with Page not found.
- `addToCart` starts a guest cart on the same press when the stored cart's session turned out to be revoked.

## In the code:
- `src/lib/api/cookies.ts`
- `src/app/[country]/[locale]/(checkout)/checkout/[id]/page.tsx`
- `src/lib/actions/cart.ts`
