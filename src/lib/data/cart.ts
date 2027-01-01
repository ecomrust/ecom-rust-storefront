import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { StoreApiError, type Cart, type Order } from "@ecom/sdk";
import { storeClient } from "@/lib/api/client";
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

/** The open cart of this browser, without its token. */
export const getCart = cache(async (): Promise<Cart | null> => {
  const cookie = await readCart();
  if (!cookie) return null;
  try {
    const cart = await storeClient().getCart(cookie);
    return cart.completed_at ? null : toClientCart(cart);
  } catch (error) {
    if (isGone(error)) return null;
    throw error;
  }
});

/** Finds the token that bought `orderId`, including when completion's response was lost. */
export async function purchaseToken(orderId: string): Promise<{ token: string; owner?: string } | undefined> {
  const placed = (await readPlaced()).find((entry) => entry.id === orderId);
  if (placed) return { token: placed.token, owner: placed.owner };
  const cookie = await readCart();
  if (!cookie) return undefined;
  try {
    const cart = await storeClient().getCart(cookie);
    return cart.completed_at && cart.order_id === orderId ? { token: cookie.token, owner: cookie.owner } : undefined;
  } catch (error) {
    if (isGone(error)) return undefined;
    throw error;
  }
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
export async function checkoutCart(cookie: CartCookie): Promise<Cart | undefined> {
  try {
    return await storeClient().getCart(cookie);
  } catch (error) {
    if (error instanceof StoreApiError && error.code === "invalid_token") return undefined;
    if (isNotFound(error)) notFound();
    throw error;
  }
}
