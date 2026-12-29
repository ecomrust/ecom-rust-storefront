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
