import "server-only";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { StoreClient } from "@ecom/sdk";
import { getConfig } from "@/lib/config";
import { currentAccess, renewedAccess } from "./session";

let client: StoreClient | undefined;

/** The address the outermost of `hops` trusted proxies appended to `X-Forwarded-For`. */
export function forwardedAddress(header: string | null, hops: number): string | undefined {
  if (!header || hops < 1) return undefined;
  const address = header.split(",").at(-hops)?.trim();
  // Node accepts zoned IPv6 addresses, which the kernel refuses.
  return address && !address.includes("%") && isIP(address) ? address : undefined;
}

async function buyerIp(hops: number) {
  if (hops < 1) return undefined;
  try {
    return forwardedAddress((await headers()).get("x-forwarded-for"), hops);
  } catch (error) {
    unstable_rethrow(error);
    return undefined;
  }
}

export function storeClient(): StoreClient {
  const { apiUrl, apiKey, trustedProxyHops } = getConfig();
  return (client ??= new StoreClient({
    baseUrl: apiUrl,
    apiKey,
    buyerIp: () => buyerIp(trustedProxyHops),
    accessToken: (owner) => currentAccess(storeClient, owner),
    refreshAccess: (rejected) => renewedAccess(storeClient, rejected),
  }));
}
