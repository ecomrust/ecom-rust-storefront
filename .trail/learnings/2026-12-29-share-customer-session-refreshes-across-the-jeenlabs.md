---
title: Share customer session refreshes across the whole process
author: JeenLabs
date: 2026-12-29
branch: cursor/storefront-accounts-22fb
id: l-3f0ab008
scope: repo
status: active
src: agent
touches:
  - e2e/fake-store.mjs
  - sdk/typescript/index.ts
  - sdk/typescript/openapi.json
  - sdk/typescript/types.ts
  - src/lib/api/client.ts
  - src/lib/api/cookies.ts
  - src/lib/api/errors.ts
  - src/proxy.ts
  - tests/sdk.test.ts
---

## Decided
- The refresh map lives on `globalThis`, because Next.js loads the proxy and the app as separate module copies, and reusing a refresh token revokes the customer's session.
- `run` marks Server Actions with an `AsyncLocalStorage`, so `storeClient` refreshes an expiring or rejected access token only where cookies can be written.
- The proxy passes the buyer address to `refreshSession` itself, since `headers()` from `next/headers` is not available there.
- Catalog and `/auth/*` calls carry no bearer token, so a revoked session does not break browsing or signing in again.

## In the code:
- `src/lib/api/session.ts`
- `src/lib/api/client.ts`
- `src/lib/api/errors.ts`
- `src/proxy.ts`
- `sdk/typescript/index.ts`
