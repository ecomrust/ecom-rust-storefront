---
title: Trade cart reads need the customer session when prices are hidden
author: Cursor
date: 2027-01-01
branch: cursor/storefront-b2b-22fb
id: l-1824b774
scope: repo
status: active
src: agent
touches:
  - ".env.example"
  - e2e/live-run.mjs
  - playwright.config.ts
  - sdk/typescript/index.ts
  - sdk/typescript/openapi.json
  - sdk/typescript/types.ts
  - "src/app/[country]/[locale]/(checkout)/checkout/[id]/page.tsx"
  - "src/app/[country]/[locale]/(checkout)/confirm-payment/[id]/page.tsx"
  - "src/app/[country]/[locale]/(checkout)/order-placed/[id]/page.tsx"
  - "src/app/[country]/[locale]/(shop)/layout.tsx"
---

## Decided
- A prices-hidden trade channel nulls cart line prices unless the request carries the signed-in customer's token. Quantity-break quotes therefore create and edit the cart with that session, not with the cart token alone.
- Store catalog reads send `company_id` only after the signed-in buyer has a company the cart can stamp. A guest catalog read on that channel omits prices, and the listing drops price filters so a price query cannot change the result set.
## Tried and ruled out
- Quoting breaks with only the cart token: quantity 6 was accepted, but every line price came back null and the product page showed no breaks.
- Pointing the kernel build at the shared checkout target: the plugin host looks for guest wasm under the plugin directory, and that shared target made the host build fail.
## Watch out
- A quote cart left open holds stock. Seed enough stock for both viewports, or the second product page fails with `out_of_stock`.
## In the code
- `src/lib/b2b/access.ts` `quoteBreaks`
- `src/lib/data/catalog.ts` `listProducts`
- `e2e/live-run.mjs` `seedB2b`
