import { NextResponse, type NextRequest } from "next/server";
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
  const response = NextResponse.next();
  response.headers.set("Content-Security-Policy", csp());
  return response;
}

function csp() {
  const dev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    // Product images are absolute URLs on the kernel's public_url, which need not match the configured API origin.
    "img-src 'self' data: https: http:",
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
