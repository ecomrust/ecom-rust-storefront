import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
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
