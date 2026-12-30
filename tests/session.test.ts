import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { StoreApiError, type Session } from "@ecom/sdk";

const jar = vi.hoisted(() => new Map<string, string>());
const api = vi.hoisted(() => ({ refreshSession: vi.fn() }));
vi.mock("@/lib/config", () => ({
  getConfig: () => ({ cookieSecret: "s".repeat(32), imageOrigins: [], trustedProxyHops: 1, apiUrl: "http://kernel.test", apiKey: "pk" }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name)! } : undefined),
    set: (c: { name: string; value: string; maxAge: number } | string, value?: string, options?: { maxAge: number }) => {
      const { name, value: v, maxAge } = typeof c === "string" ? { name: c, value: value!, maxAge: options!.maxAge } : c;
      if (maxAge) jar.set(name, v);
      else jar.delete(name);
    },
  }),
}));
vi.mock("@/lib/api/client", async (original) => ({ ...(await original<typeof import("@/lib/api/client")>()), storeClient: () => api }));

const cookies = await import("@/lib/api/cookies");
const session = await import("@/lib/api/session");
const { proxy } = await import("@/proxy");

let n = 0;
const tokens = (expires_in = 900): Session => ({ access_token: `a${++n}`, customer_id: "c", expires_in, refresh_token: `r${n}` });
const store = (s: Session) => cookies.writeCookies(cookies.sessionCookies(s));
const client = () => api as never;

beforeEach(() => {
  jar.clear();
  api.refreshSession.mockReset();
});

describe("customer session", () => {
  it("keeps both tokens in HttpOnly cookies", () => {
    const writes = cookies.sessionCookies(tokens());
    expect(writes.map((w) => w.name)).toEqual(["ecom_access", "ecom_refresh"]);
    expect(writes.every((w) => w.httpOnly && w.sameSite === "lax")).toBe(true);
    expect(writes[1].maxAge).toBe(14 * 24 * 60 * 60);
  });

  it("shares one refresh between concurrent and late callers", async () => {
    const old = tokens();
    const next = tokens();
    api.refreshSession.mockResolvedValue(next);
    const refresh = { token: old.refresh_token, owner: "o" };
    const both = await Promise.all([session.refreshWrites(client(), refresh), session.refreshWrites(client(), refresh)]);
    const late = await session.refreshWrites(client(), refresh);
    expect(api.refreshSession).toHaveBeenCalledTimes(1);
    expect([...both, late].every((r) => r.session === next)).toBe(true);
  });

  it("refreshes in actions only", async () => {
    await store(tokens(60));
    const next = tokens();
    api.refreshSession.mockResolvedValue(next);
    const before = (await cookies.readAccess())!.token;
    expect(await session.currentAccess(client)).toBe(before);
    expect(api.refreshSession).not.toHaveBeenCalled();
    expect(await session.inAction(() => session.currentAccess(client))).toBe(next.access_token);
    expect(await cookies.readRefresh()).toBe(next.refresh_token);
  });

  it("renews a rejected token in an action", async () => {
    const old = tokens();
    await store(old);
    const next = tokens();
    api.refreshSession.mockResolvedValue(next);
    expect(await session.renewedAccess(client, old.access_token)).toBeUndefined();
    expect(await session.inAction(() => session.renewedAccess(client, old.access_token))).toBe(next.access_token);
  });

  it("clears the session on an invalid refresh token and keeps it through an outage", async () => {
    const old = tokens(0);
    await store(old);
    api.refreshSession.mockRejectedValueOnce(new StoreApiError(503, "network_error", ""));
    expect(await session.inAction(() => session.currentAccess(client))).toBeUndefined();
    expect(await cookies.readRefresh()).toBe(old.refresh_token);
    api.refreshSession.mockRejectedValueOnce(new StoreApiError(401, "invalid_refresh_token", ""));
    await expect(session.inAction(() => session.currentAccess(client))).rejects.toMatchObject({ code: "invalid_token" });
    expect(await cookies.readRefresh()).toBeUndefined();
  });

  it("refreshes in the proxy and forwards the new cookies", async () => {
    const [, refresh] = cookies.sessionCookies(tokens());
    const next = tokens();
    api.refreshSession.mockResolvedValue(next);
    const request = new NextRequest("http://shop.test/us/en/account", {
      headers: { cookie: `${refresh.name}=${refresh.value}`, "x-forwarded-for": "203.0.113.9" },
    });
    const response = await proxy(request);
    expect(api.refreshSession).toHaveBeenCalledWith(expect.any(String), "203.0.113.9");
    const forwarded = response.headers.get("x-middleware-request-cookie") ?? "";
    expect(forwarded).toContain("ecom_access=");
    expect(forwarded).not.toContain(refresh.value);
    expect(response.cookies.get("ecom_refresh")?.httpOnly).toBe(true);
  });
});

describe("purchase cookies", () => {
  const purchases = async (owner?: string) => {
    await cookies.writePayment({ cart_id: "k", session_id: "s", key: "x", owner });
    await cookies.recordPlaced({ cart_id: "k", id: "o", token: "t", owner });
    await cookies.writeCart({ id: "k", token: "t", owner });
  };
  const visible = async () => [Boolean(await cookies.readCart()), Boolean(await cookies.readPayment()), (await cookies.readPlaced()).length];

  it("belong only to the session that stored them", async () => {
    await store(tokens());
    const { owner } = (await cookies.readSession())!;
    await purchases(owner);
    expect(await visible()).toEqual([true, true, 1]);
    const refresh = jar.get("ecom_refresh")!;
    jar.delete("ecom_refresh");
    expect(await visible()).toEqual([false, false, 0]);
    await store(tokens());
    expect(await visible()).toEqual([false, false, 0]);
    jar.set("ecom_refresh", refresh);
    expect(await visible()).toEqual([true, true, 1]);
  });

  it("keep their owner across a refresh", async () => {
    await store(tokens(60));
    const { owner } = (await cookies.readSession())!;
    await purchases(owner);
    api.refreshSession.mockResolvedValue(tokens());
    await session.inAction(() => session.currentAccess(client, owner));
    expect(await visible()).toEqual([true, true, 1]);
  });

  it("cannot be used or written once the session ended", async () => {
    await store(tokens());
    const { owner } = (await cookies.readSession())!;
    const access = (await cookies.readAccess())!.token;
    api.refreshSession.mockRejectedValueOnce(new StoreApiError(401, "invalid_refresh_token", ""));
    expect(await session.inAction(() => session.renewedAccess(client, access))).toBeUndefined();
    await expect(session.currentAccess(client, owner)).rejects.toMatchObject({ code: "invalid_token" });
    await expect(cookies.recordPlaced({ cart_id: "k", id: "o", token: "t", owner })).rejects.toMatchObject({ code: "invalid_token" });
    await expect(cookies.writePayment({ cart_id: "k", session_id: "s", key: "x", owner })).rejects.toMatchObject({ code: "invalid_token" });
    expect(jar.size).toBe(0);
  });

  it("remember which checkout an ended session closed", async () => {
    await store(tokens());
    await purchases((await cookies.readSession())!.owner);
    api.refreshSession.mockRejectedValueOnce(new StoreApiError(401, "invalid_refresh_token", ""));
    const access = (await cookies.readAccess())!.token;
    await session.inAction(() => session.renewedAccess(client, access));
    expect(await cookies.sessionEndedFor("k")).toBe(true);
    expect(await cookies.sessionEndedFor("other")).toBe(false);
    await cookies.clearEnded();
    expect(await cookies.sessionEndedFor("k")).toBe(false);
  });

  it("move from a guest to the session that guest starts", async () => {
    await purchases();
    await cookies.adoptGuestPurchases("mine");
    await cookies.writeCookies(cookies.sessionCookies(tokens(), "mine"));
    expect(await visible()).toEqual([true, true, 1]);
    expect((await cookies.readCart())!.owner).toBe("mine");
  });

  it("are cleared by the proxy after their session expired", async () => {
    await store(tokens());
    await purchases((await cookies.readSession())!.owner);
    const cookie = [...jar].filter(([name]) => name !== "ecom_refresh").map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await proxy(new NextRequest("http://shop.test/us/en/cart", { headers: { cookie } }));
    for (const name of ["ecom_cart", "ecom_payment", "ecom_placed"]) expect(response.cookies.get(name)?.maxAge).toBe(0);
  });
});
