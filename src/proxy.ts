import { NextResponse, type NextRequest } from "next/server";
import { getConfig } from "@/lib/config";
import { defaultRegion, prefix } from "@/i18n/routing";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const base = prefix(defaultRegion());
  if (pathname !== base && !pathname.startsWith(`${base}/`)) {
    const url = request.nextUrl.clone();
    const segments = pathname.split("/").filter(Boolean);
    // Other two-letter countries switch to the default pair; bare paths gain the prefix.
    const prefixed = /^[a-z]{2}$/i.test(segments[0] ?? "") && /^[a-z]{2}(-[a-z]{2})?$/i.test(segments[1] ?? "");
    const rest = (prefixed ? segments.slice(2) : segments).join("/");
    url.pathname = rest ? `${base}/${rest}` : base;
    return NextResponse.redirect(url);
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = csp(nonce);
  const headers = new Headers(request.headers);
  // Next.js reads the nonce from this request header and applies it to its scripts.
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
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
