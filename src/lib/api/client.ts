import "server-only";
import { StoreClient } from "@ecom/sdk";
import { getConfig } from "@/lib/config";

let client: StoreClient | undefined;

export function storeClient(): StoreClient {
  const { apiUrl, apiKey } = getConfig();
  return (client ??= new StoreClient({ baseUrl: apiUrl, apiKey }));
}
