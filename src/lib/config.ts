import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";

const origin = z.url({ protocol: /^https?$/ }).transform((value) => new URL(value).origin);

const schema = z.object({
  ECOM_API_URL: origin,
  ECOM_PUBLISHABLE_KEY: z.string().min(1),
  ECOM_B2B_PUBLISHABLE_KEY: z.string().min(1).optional(),
  ECOM_B2B_CHANNEL: z.string().min(1).optional(),
  ECOM_COOKIE_SECRET: z.string().min(32).optional(),
  ECOM_IMAGE_ORIGIN: origin.optional(),
  SITE_URL: origin.optional(),
  // Browser tests run a production build, so this is limited to loopback hosts.
  ECOM_DEV_PAYMENT_ORIGIN: z.url({ protocol: /^https?$/ })
    .refine((value) => URL.canParse(value) && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(value).hostname))
    .transform((value) => new URL(value).origin)
    .optional(),
  ECOM_TRUSTED_PROXY_HOPS: z.string().regex(/^\d{1,2}$/).transform(Number).default(0),
});

export interface Config {
  apiUrl: string;
  apiKey: string;
  b2bApiKey?: string;
  b2bChannel: string;
  cookieSecret: string;
  imageOrigins: string[];
  trustedProxyHops: number;
  siteUrl?: string;
  devPaymentOrigin?: string;
}

let cached: Config | undefined;

export function parseConfig(env: Record<string, string | undefined>): Config {
  const values = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ""));
  const parsed = schema.safeParse(values);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")))];
    throw new Error(`Invalid or missing storefront configuration: ${names.join(", ")}`);
  }
  const config = parsed.data;
  let cookieSecret = config.ECOM_COOKIE_SECRET;
  if (!cookieSecret) {
    if (env.NODE_ENV === "production") throw new Error("Invalid or missing storefront configuration: ECOM_COOKIE_SECRET");
    const scope = globalThis as { ecomCookieSecret?: string };
    cookieSecret = scope.ecomCookieSecret ??= randomBytes(32).toString("hex");
  }
  return {
    apiUrl: config.ECOM_API_URL,
    apiKey: config.ECOM_PUBLISHABLE_KEY,
    b2bApiKey: config.ECOM_B2B_PUBLISHABLE_KEY,
    b2bChannel: config.ECOM_B2B_CHANNEL ?? "wholesale",
    cookieSecret,
    trustedProxyHops: config.ECOM_TRUSTED_PROXY_HOPS,
    siteUrl: config.SITE_URL,
    devPaymentOrigin: config.ECOM_DEV_PAYMENT_ORIGIN,
    imageOrigins: [...new Set([config.ECOM_API_URL, config.ECOM_IMAGE_ORIGIN].filter((o): o is string => Boolean(o)))],
  };
}

export function getConfig(): Config {
  return (cached ??= parseConfig(process.env));
}
