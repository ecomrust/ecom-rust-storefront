import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

// `E2E_LIVE=1` runs against a real ecom server; otherwise an in-memory contract fake stands in.
const live = process.env.E2E_LIVE === "1";
const appPort = Number(process.env.E2E_PORT || 3101);
const fakePort = Number(process.env.FAKE_STORE_PORT || 4010);

if (live && (!process.env.ECOM_API_URL || !process.env.ECOM_PUBLISHABLE_KEY)) {
  throw new Error("E2E_LIVE=1 needs ECOM_API_URL and ECOM_PUBLISHABLE_KEY");
}
if (!live) {
  process.env.ECOM_API_URL = `http://127.0.0.1:${fakePort}`;
  process.env.ECOM_PUBLISHABLE_KEY = "pk_fake_storefront_e2e_7f3a9c";
}
const baseURL = `http://localhost:${appPort}`;
const storefrontEnv = {
  SITE_URL: baseURL,
  ECOM_DEV_PAYMENT_ORIGIN: live ? (process.env.ECOM_DEV_PAYMENT_ORIGIN ?? "") : process.env.ECOM_API_URL!,
  ECOM_API_URL: process.env.ECOM_API_URL!,
  ECOM_PUBLISHABLE_KEY: process.env.ECOM_PUBLISHABLE_KEY!,
  ECOM_B2B_PUBLISHABLE_KEY: process.env.ECOM_B2B_PUBLISHABLE_KEY ?? "",
  ECOM_B2B_CHANNEL: process.env.ECOM_B2B_CHANNEL ?? "",
  ECOM_IMAGE_ORIGIN: live ? (process.env.ECOM_IMAGE_ORIGIN ?? "") : "",
  ECOM_COOKIE_SECRET: randomBytes(32).toString("hex"),
  ECOM_TRUSTED_PROXY_HOPS: live ? (process.env.ECOM_TRUSTED_PROXY_HOPS ?? "") : "1",
  ECOM_DEFAULT_COUNTRY: "us",
  ECOM_DEFAULT_LOCALE: "en",
  NEXT_TELEMETRY_DISABLED: "1",
};

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 90_000,
  reporter: "list",
  use: { baseURL, trace: "off" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "mobile", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 }, hasTouch: true } },
  ],
  webServer: [
    ...(live
      ? []
      : [{
          command: "node e2e/fake-store.mjs",
          url: `${storefrontEnv.ECOM_API_URL}/health`,
          env: { FAKE_STORE_PORT: String(fakePort), ECOM_PUBLISHABLE_KEY: storefrontEnv.ECOM_PUBLISHABLE_KEY },
        }]),
    {
      command: `npx next build && npx next start -p ${appPort}`,
      url: `${baseURL}/api/health`,
      env: storefrontEnv,
      timeout: 180_000,
    },
  ],
});
