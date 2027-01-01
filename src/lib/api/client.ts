import "server-only";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { StoreClient } from "@ecom/sdk";
import { getConfig } from "@/lib/config";
import { currentAccess, renewedAccess } from "./session";

export type Surface = "shop" | "b2b";

let shop: StoreClient | undefined;
let trade: StoreClient | undefined;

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

function make(apiKey: string, channel?: string): StoreClient {
  const { apiUrl, trustedProxyHops } = getConfig();
  return new StoreClient({
    baseUrl: apiUrl,
    apiKey,
    channel,
    buyerIp: () => buyerIp(trustedProxyHops),
    accessToken: (owner) => currentAccess(storeClient, owner),
    refreshAccess: (rejected) => renewedAccess(storeClient, rejected),
  });
}

export function storeClient(): StoreClient {
  const { apiKey } = getConfig();
  return (shop ??= make(apiKey));
}

export const b2bEnabled = () => Boolean(getConfig().b2bApiKey);

export function b2bClient(): StoreClient {
  const { b2bApiKey, b2bChannel } = getConfig();
  if (!b2bApiKey) throw new Error("B2B is not enabled");
  return (trade ??= make(b2bApiKey, b2bChannel));
}

export const clientFor = (surface: Surface) => (surface === "b2b" ? b2bClient() : storeClient());
