import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { StoreApiError } from "@ecom/sdk";
import { storeClient } from "@/lib/api/client";
import { listingQuery, type ListingParams } from "@/lib/utils/listing";

// Deferring to request time lets `next build` run without a reachable API.
async function api() {
  await connection();
  return storeClient();
}

export async function orNotFound<T>(pending: Promise<T>): Promise<T> {
  try {
    return await pending;
  } catch (error) {
    if (error instanceof StoreApiError && error.status === 404) notFound();
    throw error;
  }
}

/** Decodes and checks one resource path segment. */
export function pathSegment(raw: string): string {
  let value: string;
  try {
    value = decodeURIComponent(raw);
  } catch {
    notFound();
  }
  if (!value || value === "." || value === ".." || /[/\\?#\u0000-\u001f]/.test(value)) notFound();
  return value;
}

async function optional<T>(load: () => Promise<T>, fallback: T): Promise<T> {
  await connection();
  try {
    return await load();
  } catch (error) {
    console.error("Optional storefront read failed", error instanceof StoreApiError ? error.code : error);
    return fallback;
  }
}

export const getStore = cache(async () => (await api()).getStore());

export const storeName = async () => (await optional(getStore, undefined))?.name;

export const taxInclusive = async () => Boolean((await optional(getStore, undefined))?.tax_inclusive);

export const listCategories = cache(() => optional(async () => (await (await api()).listCategories()).data, []));

export const getProduct = cache(async (slug: string) => orNotFound((await api()).getProduct(slug)));

export const getCategory = cache(async (permalink: string) => orNotFound((await api()).getCategory(permalink)));

export async function listProducts(params: ListingParams, categoryId?: string) {
  const client = await api();
  const query = listingQuery(params, categoryId);
  try {
    return await client.listProducts(query);
  } catch (error) {
    // A cursor the API no longer accepts restarts the listing.
    if (query.cursor && error instanceof StoreApiError && (error.code === "invalid_cursor" || error.code === "validation_error")) {
      return client.listProducts({ ...query, cursor: undefined });
    }
    throw error;
  }
}
