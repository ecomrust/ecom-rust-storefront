import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { StoreApiError } from "@ecom/sdk";
import { b2bClient, b2bEnabled, storeClient, type Surface } from "@/lib/api/client";
import { listingQuery, type ListingParams } from "@/lib/utils/listing";

// Deferring to request time lets `next build` run without a reachable API.
async function api(surface: Surface = "shop") {
  await connection();
  return surface === "b2b" ? b2bClient() : storeClient();
}

export { b2bEnabled };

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

export const listCategories = cache((surface: Surface = "shop") =>
  optional(async () => (await (await api(surface)).listCategories()).data, []),
);

export async function listProductFilters(params: ListingParams, categoryId?: string, surface: Surface = "shop", companyId?: string) {
  const client = await api(surface);
  return client.listProductFilters({ ...listingQuery(params, categoryId), companyId, customer: surface === "b2b" });
}

export const getProduct = cache(async (slug: string, surface: Surface = "shop", companyId?: string) =>
  orNotFound((await api(surface)).getProduct(slug, { companyId, customer: surface === "b2b" })),
);

export const getCategory = cache(async (permalink: string, surface: Surface = "shop") =>
  orNotFound((await api(surface)).getCategory(permalink)),
);

export async function listProducts(params: ListingParams, categoryId?: string, surface: Surface = "shop", companyId?: string) {
  const client = await api(surface);
  const query = { ...listingQuery(params, categoryId), companyId, customer: surface === "b2b" };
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
