import { NextResponse, type NextRequest } from "next/server";
import { signInHref } from "@/lib/account";
import { getConfig } from "@/lib/config";
import { defaultRegion, prefix } from "@/i18n/routing";
import { forwardedAddress, storeClient } from "@/lib/api/client";
import { ACCESS, cookieIn, endedSession, refreshIn, stalePurchases, type AccessCookie, type CookieWrite } from "@/lib/api/cookies";
import { expiring, refreshWrites } from "@/lib/api/session";

const isDownload = (rest: string) => rest === "downloads" || rest.startsWith("downloads/");
const isPrivate = (rest: string) => rest === "account/reset-password" || isDownload(rest);

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const base = prefix(defaultRegion());
  if (pathname !== base && !pathname.startsWith(`${base}/`)) {
    const url = request.nextUrl.clone();
    const segments = pathname.split("/").filter(Boolean);
    // Other two-letter countries switch to the default pair; bare paths gain the prefix.
    const prefixed = /^[a-z]{2}$/i.test(segments[0] ?? "") && /^[a-z]{2}(-[a-z]{2})?$/i.test(segments[1] ?? "");
    const rest = (prefixed ? segments.slice(2) : segments).join("/");
    url.pathname = rest ? `${base}/${rest}` : base;
    const redirect = NextResponse.redirect(url);
    if (isPrivate(rest)) {
      redirect.headers.set("Referrer-Policy", "no-referrer");
      redirect.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    return redirect;
  }
  let writes: CookieWrite[] = [];
  const apply = (next: CookieWrite[]) => {
    for (const { name, value, maxAge } of next) {
      if (maxAge) request.cookies.set(name, value);
      else request.cookies.delete(name);
    }
    writes = [...writes, ...next];
  };
  const refresh = refreshIn(request.cookies);
  if (refresh && expiring(cookieIn<AccessCookie>(request.cookies, ACCESS))) {
    const buyer = forwardedAddress(request.headers.get("x-forwarded-for"), getConfig().trustedProxyHops);
    const refreshed = await refreshWrites(storeClient(), refresh, buyer);
    apply(refreshed.writes.length && !refreshed.session ? endedSession(request.cookies) : refreshed.writes);
  }
  apply(stalePurchases(request.cookies));
  const rest = pathname.slice(base.length);
  const guarded = rest.startsWith("/account/") && !["/account/register", "/account/forgot-password", "/account/reset-password"].includes(rest);
  if (guarded && request.method === "GET" && !refreshIn(request.cookies)) {
    const redirect = NextResponse.redirect(new URL(signInHref(base, `${pathname}${request.nextUrl.search}`), request.url));
    for (const write of writes) redirect.cookies.set(write);
    return redirect;
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = csp(nonce);
  const headers = new Headers(request.headers);
  // Next.js reads the nonce from this request header and applies it to its scripts.
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  if (isPrivate(rest.slice(1))) {
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  for (const write of writes) response.cookies.set(write);
  return response;
}

function csp(nonce: string) {
  const dev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: ${getConfig().imageOrigins.join(" ")}`,
    "connect-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join("; ");
}

export const config = {
  matcher: ["/((?!_next/|api/|icon.svg|favicon.ico|robots.txt).*)"],
};
