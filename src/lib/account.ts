import type { Address, PickupLocation, SavedAddress } from "@ecom/sdk/types";

export const passwordValid = (value: string) => {
  const length = [...value].length;
  return length >= 10 && length <= 128;
};

/** A same-origin path under `base`, or undefined for anything else. */
export function returnPath(value: unknown, base: string): string | undefined {
  if (typeof value !== "string" || value.length > 2048 || !value.startsWith("/") || value.startsWith("//")) return undefined;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return undefined;
  const [path] = value.split(/[?#]/);
  if (/%(2f|5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(path)) return undefined;
  const origin = "http://storefront.invalid";
  const url = new URL(value, origin);
  if (url.origin !== origin || url.pathname.startsWith("//")) return undefined;
  if (url.pathname !== base && !url.pathname.startsWith(`${base}/`)) return undefined;
  return `${url.pathname}${url.search}${url.hash}`;
}

export const signInHref = (base: string, next?: string) =>
  next ? `${base}/account?next=${encodeURIComponent(next)}` : `${base}/account`;

export function addressLines(a: Address): string[] {
  const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" ");
  return [
    join(a.first_name, a.last_name),
    a.address1 ?? "",
    a.address2 ?? "",
    [a.city, join(a.state_code, a.postal_code)].filter(Boolean).join(", "),
    a.country_code,
  ].filter(Boolean);
}

export const addressTitle = (a: SavedAddress) => a.label || [a.first_name, a.last_name].filter(Boolean).join(" ");

export const isDefault = (a: SavedAddress) => a.is_default_shipping || a.is_default_billing;

/** Only web links are followed for tracking. */
export function trackingHref(url: string | null | undefined): string | undefined {
  if (!url || !URL.canParse(url)) return undefined;
  const parsed = new URL(url);
  return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : undefined;
}

export const pickupLines = (l: PickupLocation) =>
  addressLines({ ...l, city: l.city ?? "", country_code: l.country_code ?? "" });
