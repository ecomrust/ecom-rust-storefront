import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { StoreApiError, type Cart, type Order } from "@ecom/sdk";
import { clientFor, storeClient, type Surface } from "@/lib/api/client";
import { getConfig } from "@/lib/config";
import { readCart, readPlaced, type CartCookie } from "@/lib/api/cookies";

export function toClientCart(cart: Cart & { token?: string | null }): Cart {
  const { token: _token, ...rest } = cart;
  return rest;
}

/** Confirmation shows no download links, so their tokens stay on the server. */
export function withoutDownloads({ digital_links: _links, ...order }: Order): Order {
  return order;
}

export const isNotFound = (error: unknown) => error instanceof StoreApiError && error.status === 404;
/** A purchase whose customer session ended is gone for this browser. */
export const isGone = (error: unknown) => isNotFound(error) || (error instanceof StoreApiError && error.code === "invalid_token");

export async function heldCart(cartId: string): Promise<CartCookie | undefined> {
  const shop = await readCart();
  if (shop?.id === cartId) return shop;
  if (!getConfig().b2bApiKey) return undefined;
  const trade = await readCart("b2b");
  return trade?.id === cartId ? trade : undefined;
}

export async function cartSurface(cartId: string): Promise<Surface> {
  if (!getConfig().b2bApiKey) return "shop";
  const trade = await readCart("b2b");
  return trade?.id === cartId ? "b2b" : "shop";
}

async function load(surface: Surface): Promise<Cart | null> {
  const cookie = await readCart(surface);
  if (!cookie) return null;
  try {
    const cart = await clientFor(surface).getCart(cookie);
    return cart.completed_at ? null : toClientCart(cart);
  } catch (error) {
    if (isGone(error)) return null;
    throw error;
  }
}

/** The open cart of this browser, without its token. */
export const getCart = cache(async (surface: Surface = "shop"): Promise<Cart | null> => load(surface));

/** Finds the token that bought `orderId`, including when completion's response was lost. */
export async function purchaseToken(orderId: string): Promise<{ token: string; owner?: string; surface: Surface } | undefined> {
  const placed = (await readPlaced()).find((entry) => entry.id === orderId);
  if (placed) {
    return { token: placed.token, owner: placed.owner, surface: placed.surface === "b2b" ? "b2b" : "shop" };
  }
  for (const surface of getConfig().b2bApiKey ? (["shop", "b2b"] as const) : (["shop"] as const)) {
    const cookie = await readCart(surface);
    if (!cookie) continue;
    try {
      const cart = await clientFor(surface).getCart(cookie);
      if (cart.completed_at && cart.order_id === orderId) return { token: cookie.token, owner: cookie.owner, surface };
    } catch (error) {
      if (!isGone(error)) throw error;
    }
  }
  return undefined;
}

export async function purchaseOrNotFound<T>(pending: Promise<T>): Promise<T> {
  try {
    return await pending;
  } catch (error) {
    if (isGone(error)) notFound();
    throw error;
  }
}

/** The cart behind a checkout page, or undefined when its customer session ended. */
export async function checkoutCart(cookie: CartCookie, surface: Surface = "shop"): Promise<Cart | undefined> {
  try {
    return await clientFor(surface).getCart(cookie);
  } catch (error) {
    if (error instanceof StoreApiError && error.code === "invalid_token") return undefined;
    if (isNotFound(error)) notFound();
    throw error;
  }
}

export { storeClient };
