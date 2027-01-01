# ecom-rust-storefront

Reference Next.js storefront and the B2B buyer portal. Fork this to customize the customer-facing site.

The storefront is a Next.js 16 App Router app. Pages and Server Actions call the Store API through the server-only TypeScript SDK in `sdk/typescript/`. The publishable key stays on the server, and the cart, order, and customer session tokens stay in signed HttpOnly cookies.

## Run

Copy `.env.example` to `.env.local` and fill it in. Create the key with `ecom api-keys create --name storefront --kind publishable --server-side`.

```bash
npm ci
npm run dev
```

Open http://localhost:3001. `npm run build` does not need a reachable API. `npm start` requires `ECOM_COOKIE_SECRET`. When the kernel `server.public_url` differs from `ECOM_API_URL`, set `ECOM_IMAGE_ORIGIN` to that origin so product images load.

When reverse proxies sit in front of the storefront, set `ECOM_TRUSTED_PROXY_HOPS` to their number. The storefront then forwards each shopper's address from `X-Forwarded-For` as `X-Ecom-Buyer-IP`, so the kernel rate-limits shoppers separately. The storefront must be reachable only through those proxies, and each proxy must append to `X-Forwarded-For`. The default `0` forwards no address, and every shopper shares the storefront server's rate limit.

Set `SITE_URL` to the storefront's public origin and the store's `storefront_url` to the same origin to offer hosted payment methods. Shoppers return from the payment page to `/confirm-payment/:id`. Payment pages must use https; for local development, `ECOM_DEV_PAYMENT_ORIGIN` allows one plain http origin on `localhost`, `127.0.0.1`, or `[::1]`.

Customers register, sign in, reset passwords, keep addresses, and read their orders under `/account`. A signed-in customer can request a return from an order after items ship. Guests can still check out. Password reset emails link to the store's `storefront_url`, so set that to this storefront's origin. Sessions refresh in `src/proxy.ts` and in Server Actions, and refreshes of one token are shared within a process. Because the kernel revokes a session whose refresh token is used twice, keep each shopper on one storefront instance when running several.

Checkout offers store pickup when the store has a pickup delivery method, and digital-only carts check out without an address. Download emails link to `/downloads/:token` on the store's `storefront_url`, and `/api/downloads/:token` serves the file through the storefront.

## Layout

- `sdk/typescript/` Store API client, wire types, and the recorded OpenAPI document.
- `src/app/[country]/[locale]/` shop and account pages in `(shop)` and checkout pages in `(checkout)`.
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

That run skips the tests that need the seeded delivery offer, coupons, and tax, and the account tests, which create customers. To run them on a real kernel:

```bash
ECOM_BIN=/path/to/ecom node e2e/live-run.mjs
```

`e2e/live-run.mjs` starts a temporary SQLite kernel, seeds a physical and a digital product, the delivery and pickup offer, coupons, and a Texas tax rate, sets the store's `storefront_url` and a mail sink, runs the suite, and stops the kernel. Set `STRIPE_MOCK_BIN` to the kernel's `stripe-mock` binary to also run hosted payment against that local mock.
