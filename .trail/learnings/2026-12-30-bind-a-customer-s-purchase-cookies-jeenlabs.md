---
title: "Bind a customer's purchase cookies to their session"
author: JeenLabs
date: 2026-12-30
branch: cursor/storefront-accounts-22fb
id: l-9f07e2ef
scope: repo
status: active
src: agent
touches:
  - e2e/account.spec.ts
  - e2e/fake-only.spec.ts
  - next.config.ts
  - sdk/typescript/index.ts
  - "src/app/[country]/[locale]/(checkout)/checkout/[id]/page.tsx"
  - "src/app/[country]/[locale]/(checkout)/confirm-payment/[id]/page.tsx"
  - "src/app/[country]/[locale]/(checkout)/order-placed/[id]/page.tsx"
  - src/components/account/address-book.tsx
  - src/components/account/auth-form.tsx
  - src/lib/actions/account.ts
---

## Decided
- Cart, payment, and placed-order cookies store the `owner` id of the session that wrote them, and are ignored unless the refresh cookie carries the same id. Purchase cookies outlive the session cookie, so clearing them only on a refused refresh left them readable.
- The SDK sends the bearer token only for owned purchases and never falls back to the cart token, so a session revoked elsewhere cannot keep using its cart.
- Starting a session over an existing one revokes the old session and drops its purchases. A guest who signs in keeps their purchases, now bound to the new session.
- The reset page calls `history.replaceState(null, ...)`. Passing Next.js's own history state left the token URL in the router, which restored it after the next Server Action.

## In the code:
- `src/lib/api/cookies.ts`
- `src/lib/api/session.ts`
- `src/lib/actions/account.ts`
- `sdk/typescript/index.ts`
- `src/components/account/auth-form.tsx`
