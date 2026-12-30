---
title: Keep a spent download until its signed file link expires
author: JeenLabs
date: 2026-12-30
branch: cursor/storefront-pickup-and-downloads-22fb
id: l-d75b0636
scope: repo
status: active
src: agent
touches:
  - e2e/fake-only.spec.ts
  - e2e/fake-store.mjs
  - e2e/storefront.spec.ts
  - sdk/typescript/index.ts
  - tests/sdk.test.ts
---

## Decided
- When a kept signed file URL fails during its four-minute window, `downloadDigitalLink` returns the file error and keeps the URL. Asking the kernel again would spend another download the buyer never received.
- A new `GET /digital_links/{token}` happens only after that window, or when the private file answers 403, which is how the kernel refuses an expired or tampered signed link.

## In the code:
- `sdk/typescript/index.ts`
- `e2e/fake-only.spec.ts`
- `e2e/storefront.spec.ts`
