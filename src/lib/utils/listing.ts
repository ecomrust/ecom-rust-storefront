import type { ProductQuery } from "@ecom/sdk";
import { isUuid } from "./ids";

export interface ListingParams {
  q?: string;
  cursor?: string;
}

type Search = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export function parseListingParams(search: Search): ListingParams {
  const q = first(search.q)?.trim().slice(0, 100) || undefined;
  const cursor = first(search.cursor);
  return { q, cursor: isUuid(cursor) ? cursor : undefined };
}

export function listingQuery({ q, cursor }: ListingParams, categoryId?: string): ProductQuery {
  return { search: q, categoryId, cursor };
}

export function listingHref(path: string, { q, cursor }: ListingParams): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}
