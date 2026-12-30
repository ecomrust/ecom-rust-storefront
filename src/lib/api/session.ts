import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { StoreApiError, type Session, type StoreClient } from "@ecom/sdk";
import { cookies } from "next/headers";
import { clearedSession, endedSession, readAccess, readSession, sessionCookies, writeCookies, type AccessCookie, type CartCookie, type CookieWrite, type RefreshCookie } from "./cookies";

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

const ended = () => new StoreApiError(401, "invalid_token", "The session ended");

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

/** The cookies to write after refreshing; none when the kernel could not answer. */
export async function refreshWrites(api: StoreClient, refresh: RefreshCookie, buyerIp?: string): Promise<{ session?: Session; writes: CookieWrite[]; error?: unknown }> {
  try {
    const session = await rotate(api, refresh.token, buyerIp);
    return { session, writes: sessionCookies(session, refresh.owner) };
  } catch (error) {
    if (error instanceof StoreApiError && error.code === "invalid_refresh_token") return { writes: clearedSession(), error };
    return { writes: [], error };
  }
}

async function refreshHere(api: StoreClient, refresh: RefreshCookie) {
  const result = await refreshWrites(api, refresh);
  if (result.writes.length) await writeCookies(result.session ? result.writes : endedSession(await cookies()));
  return result;
}

const live = (access: AccessCookie | undefined) => (access && access.expires > Date.now() / 1000 ? access.token : undefined);

/** The access token of the current session. A purchase owned by `owner` needs that session to be live. */
export async function currentAccess(api: () => StoreClient, owner?: string): Promise<string | undefined> {
  const refresh = await readSession();
  if (!refresh || (owner !== undefined && refresh.owner !== owner)) {
    if (owner !== undefined) throw ended();
    return undefined;
  }
  const access = await readAccess();
  if (access && !expiring(access)) return access.token;
  if (action.getStore()) {
    const { session, writes, error } = await refreshHere(api(), refresh);
    if (session) return session.access_token;
    if (writes.length) throw ended();
    if (owner !== undefined && !live(access)) throw error;
  }
  const token = live(access);
  if (owner !== undefined && !token) throw new StoreApiError(503, "network_error", "The session could not be refreshed");
  return token;
}

export async function renewedAccess(api: () => StoreClient, rejected: string): Promise<string | undefined> {
  if (!action.getStore()) return undefined;
  const access = await readAccess();
  const refresh = await readSession();
  if (!refresh) return undefined;
  // Another call in this action already rotated the session.
  if (access && access.token !== rejected) return access.token;
  return (await refreshHere(api(), refresh)).session?.access_token;
}

/** Gives the cart to the signed-in customer under the account's email. */
export async function attachCart(api: StoreClient, cart: CartCookie, email?: string) {
  const attached = await api.associateCart(cart);
  const owner = email?.trim().toLowerCase() ?? (await api.getCustomer()).email;
  if (attached.email !== owner) await api.updateCart(cart, { email: owner });
}
