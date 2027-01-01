import "server-only";
import { StoreApiError } from "@ecom/sdk";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { Session } from "@ecom/sdk/types";
import { getConfig } from "@/lib/config";

/** The customer session a purchase cookie belongs to; absent for guests. */
interface Owned {
  owner?: string;
}

export interface CartCookie extends Owned {
  id: string;
  token: string;
}

export interface PlacedCookie extends Owned {
  cart_id: string;
  id: string;
  token: string;
  surface?: Surface;
}

export interface PaymentCookie extends Owned {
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

export interface AccessCookie {
  token: string;
  /** Unix seconds. */
  expires: number;
}

export interface RefreshCookie {
  token: string;
  /** Stays the same across refreshes and names this session's purchase cookies. */
  owner: string;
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

type Jar = { get(name: string): { value: string } | undefined };

/** Reads a signed cookie from any cookie jar, including the proxy's request. */
export function cookieIn<T>(jar: Jar, base: string): T | undefined {
  return verify<T>(jar.get(name(base))?.value, getConfig().cookieSecret) ?? undefined;
}

export const ACCESS = "ecom_access";
export const REFRESH = "ecom_refresh";
const ENDED = "ecom_ended";
const PURCHASES = ["ecom_cart", "ecom_b2b_cart", "ecom_payment", "ecom_b2b_payment", "ecom_placed"];

export type Surface = "shop" | "b2b";

const cartName = (surface: Surface) => (surface === "b2b" ? "ecom_b2b_cart" : "ecom_cart");
const paymentName = (surface: Surface) => (surface === "b2b" ? "ecom_b2b_payment" : "ecom_payment");

export const refreshIn = (jar: Jar) => {
  const found = cookieIn<RefreshCookie>(jar, REFRESH);
  return found?.token && found.owner ? found : undefined;
};

export const sessionCookies = (session: Session, owner: string = crypto.randomUUID()): CookieWrite[] => [
  cookie(ACCESS, { token: session.access_token, expires: Math.floor(Date.now() / 1000) + session.expires_in }, session.expires_in),
  cookie(REFRESH, { token: session.refresh_token, owner }, 14 * DAY),
];

export const clearedPurchases = (): CookieWrite[] => PURCHASES.map((base) => cookie(base, null, 0));

/** Ends the session and drops the purchases this browser held for it. */
export const clearedSession = (): CookieWrite[] => [ACCESS, REFRESH].map((base) => cookie(base, null, 0)).concat(clearedPurchases());

/** Remembers which checkout an ended session left, so that page can say why it closed. */
export function endedSession(jar: Jar): CookieWrite[] {
  const cart = cookieIn<CartCookie>(jar, "ecom_cart") ?? cookieIn<CartCookie>(jar, "ecom_b2b_cart");
  return cart ? [...clearedSession(), cookie(ENDED, cart.id, 10 * 60)] : clearedSession();
}

export const clearEnded = () => write(ENDED, null, 0);
export const sessionEndedFor = async (cartId: string) => (await read<string>(ENDED)) === cartId;

const belongs = (entry: Owned, owner: string | undefined) => entry.owner === owner;

/** Purchase cookies left by a session that is gone. */
export function stalePurchases(jar: Jar): CookieWrite[] {
  const owner = refreshIn(jar)?.owner;
  return PURCHASES.filter((base) => {
    const found = cookieIn<Owned | Owned[]>(jar, base);
    return found !== undefined && [found].flat().some((entry) => !belongs(entry, owner));
  }).map((base) => cookie(base, null, 0));
}

export async function writeCookies(writes: CookieWrite[]) {
  const jar = await cookies();
  for (const write of writes) jar.set(write);
}

export const readAccess = async () => (await read<AccessCookie>(ACCESS)) ?? undefined;
export const readSession = async () => refreshIn(await cookies());
export const readRefresh = async () => (await readSession())?.token;

async function owned<T extends Owned>(base: string): Promise<T | undefined> {
  const jar = await cookies();
  const found = cookieIn<T>(jar, base);
  return found && belongs(found, refreshIn(jar)?.owner) ? found : undefined;
}

/** Refuses to store a purchase for a session that ended during this request. */
async function keep<T extends Owned>(entry: T): Promise<T> {
  const owner = (await readSession())?.owner;
  if (!belongs(entry, owner)) throw new StoreApiError(401, "invalid_token", "The session ended");
  return entry;
}

export const readCart = (surface: Surface = "shop") => owned<CartCookie>(cartName(surface));
export const writeCart = async ({ id, token, owner }: CartCookie, surface: Surface = "shop") =>
  write(cartName(surface), await keep({ id, token, owner }), 30 * DAY);
export const clearCart = (surface: Surface = "shop") => write(cartName(surface), null, 0);

export const readPayment = (surface: Surface = "shop") => owned<PaymentCookie>(paymentName(surface));
export const writePayment = async (payment: PaymentCookie, surface: Surface = "shop") =>
  write(paymentName(surface), await keep(payment), 30 * DAY);

export async function readPlaced(): Promise<PlacedCookie[]> {
  const jar = await cookies();
  const owner = refreshIn(jar)?.owner;
  return (cookieIn<PlacedCookie[]>(jar, "ecom_placed") ?? []).filter((entry) => belongs(entry, owner));
}

/** Keeps the purchasing session's token so the confirmation page survives a reload. */
export async function recordPlaced(placed: PlacedCookie, surface: Surface = "shop") {
  await keep(placed);
  const others = (await readPlaced()).filter((entry) => entry.id !== placed.id);
  await write("ecom_placed", [{ ...placed, surface }, ...others].slice(0, 5), 7 * DAY);
  await clearCart(surface);
}

/** Ties a guest's purchases to the session that guest just started. */
export async function adoptGuestPurchases(owner: string) {
  const jar = await cookies();
  const guest = <T extends Owned>(base: string) => {
    const found = cookieIn<T>(jar, base);
    return found && found.owner === undefined ? found : undefined;
  };
  const cart = guest<CartCookie>("ecom_cart");
  const trade = guest<CartCookie>("ecom_b2b_cart");
  const payment = guest<PaymentCookie>("ecom_payment");
  const tradePay = guest<PaymentCookie>("ecom_b2b_payment");
  const placed = (cookieIn<PlacedCookie[]>(jar, "ecom_placed") ?? []).filter((entry) => entry.owner === undefined);
  await writeCookies([
    cart ? cookie("ecom_cart", { ...cart, owner }, 30 * DAY) : cookie("ecom_cart", null, 0),
    trade ? cookie("ecom_b2b_cart", { ...trade, owner }, 30 * DAY) : cookie("ecom_b2b_cart", null, 0),
    payment ? cookie("ecom_payment", { ...payment, owner }, 30 * DAY) : cookie("ecom_payment", null, 0),
    tradePay ? cookie("ecom_b2b_payment", { ...tradePay, owner }, 30 * DAY) : cookie("ecom_b2b_payment", null, 0),
    placed.length ? cookie("ecom_placed", placed.map((entry) => ({ ...entry, owner })), 7 * DAY) : cookie("ecom_placed", null, 0),
  ]);
}
