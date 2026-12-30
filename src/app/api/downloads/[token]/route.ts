import { connection } from "next/server";
import { StoreApiError } from "@ecom/sdk";
import { messagesFor } from "@/i18n";
import { defaultRegion, prefix } from "@/i18n/routing";
import { storeClient } from "@/lib/api/client";
import { isDownloadToken } from "@/lib/downloads";

const PRIVATE = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
};

type Context = { params: Promise<{ token: string }> };

const unavailable = (error: unknown) => error instanceof StoreApiError && error.code === "digital_link_unavailable";

/** Checks the link without using a download. */
export async function HEAD(_request: Request, { params }: Context) {
  await connection();
  const { token } = await params;
  const status = !isDownloadToken(token)
    ? 404
    : await storeClient().checkDigitalLink(token).then(() => 200, (error) => (unavailable(error) ? 403 : 502));
  return new Response(null, { status, headers: PRIVATE });
}

export async function GET(request: Request, { params }: Context) {
  await connection();
  // An embedded or prefetched request must not use up a download.
  const dest = request.headers.get("sec-fetch-dest");
  const purpose = request.headers.get("sec-purpose") ?? request.headers.get("purpose") ?? "";
  if ((dest && dest !== "document") || purpose.includes("prefetch")) return new Response(null, { status: 403, headers: PRIVATE });
  const { token } = await params;
  const region = defaultRegion();
  const landing = (path: string) =>
    new Response(null, { status: 303, headers: { ...PRIVATE, Location: `${prefix(region)}/downloads${path}` } });
  if (!isDownloadToken(token)) return landing("");
  try {
    const file = await storeClient().downloadDigitalLink(token);
    const disposition = file.headers.get("content-disposition") ?? "";
    const headers = new Headers({
      ...PRIVATE,
      "Content-Type": file.headers.get("content-type") ?? "application/octet-stream",
      "Content-Disposition": disposition.startsWith("attachment") ? disposition : "attachment",
    });
    const length = file.headers.get("content-length");
    if (length && !file.headers.get("content-encoding")) headers.set("Content-Length", length);
    return new Response(file.body, { headers });
  } catch (error) {
    if (unavailable(error)) return landing(`/${token}`);
    return new Response(messagesFor(region.locale).downloads.error, {
      status: 502,
      headers: { ...PRIVATE, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}
