import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { StoreApiError, type Session, type StoreClient } from "@ecom/sdk";
import { clearedSession, readAccess, readRefresh, sessionCookies, writeCookies, type AccessCookie, type CartCookie, type CookieWrite } from "./cookies";

// The proxy and the app load separate copies of this module, so the shared state lives on the process.
const scope = globalThis as {
  ecomRefreshes?: Map<string, Promise<Session>>;
  ecomAction?: AsyncLocalStorage<true>;
};
const refreshes = (scope.ecomRefreshes ??= new Map());
const action = (scope.ecomAction ??= new AsyncLocalStorage<true>());

/** Marks work that may write cookies. */
export const inAction = <T>(work: () => Promise<T>) => action.run(true, work);

export const expiring = (access: AccessCookie | undefined) => !access || access.expires - Date.now() / 1000 < 120;

/** Refreshing one token twice revokes its session, so callers share the result for a while. */
function rotate(api: StoreClient, token: string, buyerIp?: string): Promise<Session> {
  const key = createHash("sha256").update(token).digest("hex");
  let pending = refreshes.get(key);
  if (!pending) {
    pending = api.refreshSession(token, buyerIp);
    refreshes.set(key, pending);
    pending.then(
      () => setTimeout(() => refreshes.delete(key), 10_000).unref(),
      () => refreshes.delete(key),
    );
  }
  return pending;
}

/** The cookies to write after refreshing `token`; none when the kernel could not answer. */
export async function refreshWrites(api: StoreClient, token: string, buyerIp?: string): Promise<{ session?: Session; writes: CookieWrite[] }> {
  try {
    const session = await rotate(api, token, buyerIp);
    return { session, writes: sessionCookies(session) };
  } catch (error) {
    if (error instanceof StoreApiError && error.code === "invalid_refresh_token") return { writes: clearedSession() };
    return { writes: [] };
  }
}

async function refreshHere(api: StoreClient, token: string) {
  const { session, writes } = await refreshWrites(api, token);
  if (writes.length) await writeCookies(writes);
  return session?.access_token;
}

export async function currentAccess(api: () => StoreClient): Promise<string | undefined> {
  const access = await readAccess();
  if (access && !expiring(access)) return access.token;
  const refresh = action.getStore() ? await readRefresh() : undefined;
  if (refresh) {
    const fresh = await refreshHere(api(), refresh);
    if (fresh || !(await readRefresh())) return fresh;
  }
  return access && access.expires > Date.now() / 1000 ? access.token : undefined;
}

export async function renewedAccess(api: () => StoreClient, rejected: string): Promise<string | undefined> {
  if (!action.getStore()) return undefined;
  const access = await readAccess();
  // Another call in this action already rotated the session.
  if (access && access.token !== rejected) return access.token;
  const refresh = await readRefresh();
  return refresh ? refreshHere(api(), refresh) : undefined;
}

/** Gives the cart to the signed-in customer under the account's email. */
export async function attachCart(api: StoreClient, cart: CartCookie, email?: string) {
  const attached = await api.associateCart(cart);
  const owner = email?.trim().toLowerCase() ?? (await api.getCustomer()).email;
  if (attached.email !== owner) await api.updateCart(cart, { email: owner });
}
