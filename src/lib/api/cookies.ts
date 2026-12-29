import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { Session } from "@ecom/sdk/types";
import { getConfig } from "@/lib/config";

export interface CartCookie {
  id: string;
  token: string;
}

export interface PlacedCookie {
  cart_id: string;
  id: string;
  token: string;
}

export interface PaymentCookie {
  cart_id: string;
  session_id: string;
  /** The submission key the session was opened with, reused to complete its cart. */
  key: string;
}

const DAY = 24 * 60 * 60;
const secure = () => process.env.NODE_ENV === "production";
const name = (base: string) => (secure() ? `__Host-${base}` : base);

const tag = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest();

export function sign(value: unknown, secret: string): string {
  const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${payload}.${tag(payload, secret).toString("base64url")}`;
}

export function verify<T>(raw: string | undefined, secret: string): T | undefined {
  const [payload, signature, extra] = raw?.split(".") ?? [];
  if (!payload || !signature || extra !== undefined) return undefined;
  const given = Buffer.from(signature, "base64url");
  const expected = tag(payload, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;
  return JSON.parse(Buffer.from(payload, "base64url").toString()) as T;
}

async function read<T>(base: string) {
  return verify<T>((await cookies()).get(name(base))?.value, getConfig().cookieSecret);
}

async function write(base: string, value: unknown, maxAge: number) {
  (await cookies()).set(name(base), sign(value, getConfig().cookieSecret), {
    httpOnly: true,
    secure: secure(),
    sameSite: "lax",
    path: "/",
    maxAge,
  });
}

export const readCart = () => read<CartCookie>("ecom_cart");
export const writeCart = ({ id, token }: CartCookie) => write("ecom_cart", { id, token }, 30 * DAY);
export const clearCart = () => write("ecom_cart", null, 0);

export const readPayment = async () => (await read<PaymentCookie>("ecom_payment")) ?? undefined;
export const writePayment = (payment: PaymentCookie) => write("ecom_payment", payment, 30 * DAY);

export async function readPlaced(): Promise<PlacedCookie[]> {
  return (await read<PlacedCookie[]>("ecom_placed")) ?? [];
}

/** Keeps the purchasing session's token so the confirmation page survives a reload. */
export async function recordPlaced(placed: PlacedCookie) {
  const others = (await readPlaced()).filter((entry) => entry.id !== placed.id);
  await write("ecom_placed", [placed, ...others].slice(0, 5), 7 * DAY);
  await clearCart();
}

export interface AccessCookie {
  token: string;
  /** Unix seconds. */
  expires: number;
}

export interface CookieWrite {
  name: string;
  value: string;
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
}

const cookie = (base: string, value: unknown, maxAge: number): CookieWrite => ({
  name: name(base),
  value: sign(value, getConfig().cookieSecret),
  httpOnly: true,
  secure: secure(),
  sameSite: "lax",
  path: "/",
  maxAge,
});

/** Reads a signed cookie from any cookie jar, including the proxy's request. */
export function cookieIn<T>(jar: { get(name: string): { value: string } | undefined }, base: string): T | undefined {
  return verify<T>(jar.get(name(base))?.value, getConfig().cookieSecret) ?? undefined;
}

export const ACCESS = "ecom_access";
export const REFRESH = "ecom_refresh";

export const sessionCookies = (session: Session): CookieWrite[] => [
  cookie(ACCESS, { token: session.access_token, expires: Math.floor(Date.now() / 1000) + session.expires_in }, session.expires_in),
  cookie(REFRESH, session.refresh_token, 14 * DAY),
];

/** Ends the session and drops the purchases this browser held for it. */
export const clearedSession = (): CookieWrite[] =>
  [ACCESS, REFRESH, "ecom_cart", "ecom_payment", "ecom_placed"].map((base) => cookie(base, null, 0));

export async function writeCookies(writes: CookieWrite[]) {
  const jar = await cookies();
  for (const write of writes) jar.set(write);
}

export const readAccess = async () => (await read<AccessCookie>(ACCESS)) ?? undefined;
export const readRefresh = async () => (await read<string>(REFRESH)) ?? undefined;
