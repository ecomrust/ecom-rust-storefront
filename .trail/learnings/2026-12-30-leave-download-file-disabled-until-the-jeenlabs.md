---
title: Leave Download file disabled until the shopper returns
author: JeenLabs
date: 2026-12-30
branch: cursor/storefront-pickup-and-downloads-22fb
id: l-a0f2d30e
scope: repo
status: active
src: agent
touches:
  - e2e/fake-only.spec.ts
  - e2e/fake-store.mjs
  - src/components/downloads/download-button.tsx
---

## Decided
- `DownloadButton` stays disabled after a click until `pageshow` or window focus. A three-second timer re-enabled it while a slow private file was still downloading, and a second click spent another download.

## In the code:
- `src/components/downloads/download-button.tsx`
- `e2e/fake-only.spec.ts`
