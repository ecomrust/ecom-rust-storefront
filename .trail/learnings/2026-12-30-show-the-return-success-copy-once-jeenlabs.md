---
title: "Show the return success copy once, then drop the query"
author: JeenLabs
date: 2026-12-30
branch: cursor/storefront-returns-22fb
id: l-06087ede
scope: repo
status: active
replaces: l-f9d0850a
src: agent
touches:
  - e2e/account.spec.ts
  - src/components/returns/return-form.tsx
  - src/components/returns/return-list.tsx
---

## Decided
- After a successful return request, still land on the order with `returned=1` so the returns card can show "Return requested. The store will review it."
- A client notice then removes `returned` from the address with `history.replaceState`, so a reload or later visit does not keep that copy.
- When no shipped unit is still returnable, the Returns card shows "Nothing on this order can be returned right now."
- The note field caps at 2000 characters, and a `validation_error` from the return action uses the return request error copy.

## Tried and ruled out
- Leaving `returned=1` in the URL: a later visit kept telling the customer a return had just been requested.
- `router.replace` to drop the query: that re-rendered the page without the success copy before the customer could read it.

## Watch out
- Keep the success line mounted for the visit that just submitted. Only the address bar loses `returned=1`.

In the code: `src/components/returns/return-requested.tsx`, `src/components/returns/return-list.tsx`, `src/components/returns/return-form.tsx`.
