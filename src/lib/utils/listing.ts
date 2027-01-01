import type { ProductQuery } from "@ecom/sdk";
import { isUuid } from "./ids";

export interface ListingParams {
  q?: string;
  cursor?: string;
  priceMin?: string;
  priceMax?: string;
}

type Search = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const decimal = (value: string | undefined) => (value && /^\d+(\.\d+)?$/.test(value) ? value : undefined);

export function parseListingParams(search: Search, hidden = false): ListingParams {
  const q = first(search.q)?.trim().slice(0, 100) || undefined;
  const cursor = first(search.cursor);
  return {
    q,
    cursor: isUuid(cursor) ? cursor : undefined,
    priceMin: hidden ? undefined : decimal(first(search.price_min)),
    priceMax: hidden ? undefined : decimal(first(search.price_max)),
  };
}

export function listingQuery({ q, cursor, priceMin, priceMax }: ListingParams, categoryId?: string): ProductQuery {
  return { search: q, categoryId, cursor, ...(priceMin ? { priceGte: priceMin } : {}), ...(priceMax ? { priceLte: priceMax } : {}) };
}

export function listingHref(path: string, { q, cursor, priceMin, priceMax }: ListingParams): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (cursor) params.set("cursor", cursor);
  if (priceMin) params.set("price_min", priceMin);
  if (priceMax) params.set("price_max", priceMax);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}
