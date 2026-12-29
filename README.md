# ecom-rust-storefront

Reference Next.js storefront and the B2B buyer portal. Fork this to customize the customer-facing site.

The storefront is a Next.js 16 App Router app. Pages and Server Actions call the Store API through the server-only TypeScript SDK in `sdk/typescript/`. The publishable key stays on the server, and the cart and order tokens stay in signed HttpOnly cookies.

## Run

Copy `.env.example` to `.env.local` and fill it in. Create the key with `ecom api-keys create --name storefront --kind publishable --server-side`.

```bash
npm ci
npm run dev
```

Open http://localhost:3001. `npm run build` does not need a reachable API. `npm start` requires `ECOM_COOKIE_SECRET`. When the kernel `server.public_url` differs from `ECOM_API_URL`, set `ECOM_IMAGE_ORIGIN` to that origin so product images load.

## Layout

- `sdk/typescript/` Store API client, wire types, and the recorded OpenAPI document.
- `src/app/[country]/[locale]/` shop pages in `(shop)` and checkout pages in `(checkout)`.
- `src/lib/data/` reads and `src/lib/actions/` Server Actions.
- `src/components/` UI, built on `src/components/ui/` and the tokens in `src/app/globals.css`.
- `src/i18n/en.ts` interface copy.

## Test

```bash
npm test
npx playwright install chromium
npm run e2e
```

`npm run e2e` builds the app and runs the purchase flow at desktop and 375px widths against a contract fake of the Store API. To run against a live ecom server that has at least one purchasable product:

```bash
E2E_LIVE=1 ECOM_API_URL=http://localhost:8080 ECOM_PUBLISHABLE_KEY="$ECOM_PUBLISHABLE_KEY" npm run e2e
```
