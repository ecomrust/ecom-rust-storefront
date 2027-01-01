import { describe, expect, it } from "vitest";
import { StoreApiError, StoreClient } from "@ecom/sdk";
import openapi from "../sdk/typescript/openapi.json";

function recorder(respond: () => Response = () => Response.json({}), buyerIp?: () => Promise<string | undefined>) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const client = new StoreClient({
    baseUrl: "http://kernel.test/",
    apiKey: "pk_test",
    buyerIp,
    fetch: (async (url: URL, init: RequestInit) => {
      calls.push({ url, init });
      return respond();
    }) as typeof fetch,
  });
  return { client, calls };
}

const header = (init: RequestInit, name: string) => (init.headers as Record<string, string>)[name];

describe("StoreClient", () => {
  it("maps search, category and cursor to Store API filters", async () => {
    const { client, calls } = recorder();
    await client.listProducts({ search: "linen shirt", categoryId: "c1", cursor: "p1" });
    const params = calls[0].url.searchParams;
    expect(calls[0].url.pathname).toBe("/api/v1/store/products");
    expect(params.get("filter[search][contains]")).toBe("linen shirt");
    expect(params.get("filter[category_id][in]")).toBe("c1");
    expect(params.get("cursor")).toBe("p1");
    expect(header(calls[0].init, "x-ecom-api-key")).toBe("pk_test");
    expect(header(calls[0].init, "idempotency-key")).toBeUndefined();
  });

  it("sends the cart token and an Idempotency-Key on writes", async () => {
    const { client, calls } = recorder();
    await client.removeItem({ id: "c", token: "t" }, "i");
    await client.completeCart({ id: "c", token: "t", idempotencyKey: "once" }, "10.00");
    expect(header(calls[0].init, "x-ecom-cart-token")).toBe("t");
    expect(header(calls[0].init, "idempotency-key")).toBeTruthy();
    expect(header(calls[1].init, "idempotency-key")).toBe("once");
    expect(JSON.parse(calls[1].init.body as string)).toEqual({ expected_total: "10.00" });
    await client.completeCart({ id: "c", token: "t", idempotencyKey: "due" }, "18.00", "10.00");
    expect(JSON.parse(calls[2].init.body as string)).toEqual({ expected_total: "18.00", expected_amount_due: "10.00" });
  });

  it("sends the buyer address only when one is known", async () => {
    const addresses = ["203.0.113.7", undefined];
    const { client, calls } = recorder(undefined, async () => addresses.shift());
    await client.getStore();
    await client.createCart();
    expect(header(calls[0].init, "x-ecom-buyer-ip")).toBe("203.0.113.7");
    expect(header(calls[1].init, "x-ecom-buyer-ip")).toBeUndefined();
  });

  it("lists delivery methods by type and selects a cart delivery rate", async () => {
    const fulfillments = [{ id: "f", selected_delivery_rate_id: "r", delivery_rates: [{ id: "r", selected: true }] }];
    const { client, calls } = recorder(() => Response.json({ fulfillments }));
    await client.listDeliveryMethods("shipping");
    const cart = await client.selectDeliveryRate({ id: "c", token: "t" }, "f", "r");
    expect(calls[0].url.searchParams.get("filter[fulfillment_type][eq]")).toBe("shipping");
    expect(calls[1].init.method).toBe("PATCH");
    expect(calls[1].url.pathname).toBe("/api/v1/store/carts/c/fulfillments/f");
    expect(header(calls[1].init, "x-ecom-cart-token")).toBe("t");
    expect(JSON.parse(calls[1].init.body as string)).toEqual({ selected_delivery_rate_id: "r" });
    expect(cart.fulfillments[0].selected_delivery_rate_id).toBe("r");
  });

  it("applies and removes a cart discount code", async () => {
    const { client, calls } = recorder();
    await client.applyDiscountCode({ id: "c", token: "t" }, "SAVE10");
    await client.removeDiscountCode({ id: "c", token: "t" }, "a/b");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].url.pathname).toBe("/api/v1/store/carts/c/discount_codes");
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ code: "SAVE10" });
    expect(calls[1].init.method).toBe("DELETE");
    expect(calls[1].url.pathname).toBe("/api/v1/store/carts/c/discount_codes/a%2Fb");
    expect(header(calls[1].init, "x-ecom-cart-token")).toBe("t");
    await client.removeDiscountCode({ id: "c", token: "t" }, "..");
    await client.removeDiscountCode({ id: "c", token: "t" }, ".");
    expect(calls[2].url.pathname).toBe("/api/v1/store/carts/c/discount_codes/%20..");
    expect(calls[3].url.pathname).toBe("/api/v1/store/carts/c/discount_codes/%20.");
  });

  it("creates, reads, and completes a payment session", async () => {
    const { client, calls } = recorder();
    const auth = { id: "c", token: "t", idempotencyKey: "k" };
    await client.createPaymentSession(auth, "m", "https://shop.test/back", "10.00");
    await client.getPaymentSession(auth, "s");
    await client.completePaymentSession(auth, "s", { status: "ok" });
    expect(calls.map((c) => `${c.init.method} ${c.url.pathname}`)).toEqual([
      "POST /api/v1/store/carts/c/payment_sessions",
      "GET /api/v1/store/carts/c/payment_sessions/s",
      "POST /api/v1/store/carts/c/payment_sessions/s/complete",
    ]);
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ payment_method_id: "m", return_url: "https://shop.test/back", expected_amount_due: "10.00" });
    expect(JSON.parse(calls[2].init.body as string)).toEqual({ client_data: { status: "ok" } });
    expect(calls.every((c) => header(c.init, "x-ecom-cart-token") === "t")).toBe(true);
    expect(header(calls[2].init, "idempotency-key")).toBe("k");
  });

  it("encodes a category permalink as one segment", async () => {
    const { client, calls } = recorder();
    await client.getCategory("shoes/boots");
    expect(calls[0].url.pathname).toBe("/api/v1/store/categories/shoes%2Fboots");
  });

  it("surfaces the error envelope", async () => {
    const { client } = recorder(() =>
      Response.json({ error: { code: "checkout_incomplete", message: "x", details: { requirements: [] }, fields: {} } }, { status: 422 }),
    );
    const error = await client.getStore().catch((e) => e);
    expect(error).toBeInstanceOf(StoreApiError);
    expect(error).toMatchObject({ status: 422, code: "checkout_incomplete", details: { requirements: [] } });
  });

  it("sends the customer's access token on purchase and account calls only", async () => {
    const calls: { url: URL; init: RequestInit }[] = [];
    const client = new StoreClient({
      baseUrl: "http://kernel.test",
      apiKey: "pk_test",
      accessToken: async () => "access",
      fetch: (async (url: URL, init: RequestInit) => (calls.push({ url, init }), Response.json({}))) as typeof fetch,
    });
    await client.getStore();
    await client.login("a@b.co", "password");
    await client.getCart({ id: "c", token: "t", owner: "o" });
    await client.getCustomer();
    await client.associateCart({ id: "c", token: "t", owner: "o" });
    await client.getCart({ id: "c", token: "t" });
    expect(calls.map((c) => header(c.init, "authorization"))).toEqual([undefined, undefined, "Bearer access", "Bearer access", "Bearer access", undefined]);
    expect(header(calls[4].init, "x-ecom-cart-token")).toBe("t");
  });

  it("retries a rejected access token once with a fresh one", async () => {
    const seen: (string | undefined)[] = [];
    const client = (fresh?: string) => new StoreClient({
      baseUrl: "http://kernel.test",
      apiKey: "pk_test",
      accessToken: async () => "old",
      refreshAccess: async () => fresh,
      fetch: (async (_url: URL, init: RequestInit) => {
        const sent = header(init, "authorization");
        seen.push(sent);
        return sent === "Bearer old" ? Response.json({ error: { code: "invalid_token" } }, { status: 401 }) : Response.json({});
      }) as typeof fetch,
    });
    await client("new").getCustomer();
    await expect(client().getCart({ id: "c", token: "t", owner: "o" })).rejects.toMatchObject({ code: "invalid_token" });
    await expect(client().getOrder("x", "t", "o")).rejects.toMatchObject({ code: "invalid_token" });
    await expect(client().getCustomer()).rejects.toMatchObject({ code: "invalid_token" });
    expect(seen).toEqual(["Bearer old", "Bearer new", "Bearer old", "Bearer old", "Bearer old"]);
    await expect(recorder().client.getCart({ id: "c", token: "t", owner: "o" })).rejects.toMatchObject({ code: "invalid_token" });
  });

  it("accepts an empty 204 response", async () => {
    const { client } = recorder(() => new Response(null, { status: 204 }));
    await expect(client.logout("rt_1")).resolves.toBeUndefined();
    await expect(client.deleteAddress("a")).resolves.toBeUndefined();
  });

  it("never retries auth calls", async () => {
    const down = recorder(() => Response.json({ error: { code: "unavailable" } }, { status: 503 }));
    await expect(down.client.refreshSession("rt_1")).rejects.toMatchObject({ status: 503 });
    expect(down.calls).toHaveLength(1);
    const lost = recorder(() => { throw new TypeError("fetch failed"); });
    await expect(lost.client.login("a@b.co", "x")).rejects.toMatchObject({ code: "network_error" });
    expect(lost.calls).toHaveLength(1);
    await expect(down.client.getStore()).rejects.toMatchObject({ status: 503 });
    expect(down.calls).toHaveLength(3);
  });

  it("pages through the customer's orders", async () => {
    const { client, calls } = recorder();
    await client.listOrders({ cursor: "o1", limit: 20 });
    expect(calls[0].url.search).toBe("?cursor=o1&limit=20");
  });

  it("lists and creates customer returns on an order", async () => {
    const calls: { url: URL; init: RequestInit }[] = [];
    const client = new StoreClient({
      baseUrl: "http://kernel.test",
      apiKey: "pk_test",
      accessToken: async () => "access",
      fetch: (async (url: URL, init: RequestInit) => (calls.push({ url, init }), Response.json({ data: [] }))) as typeof fetch,
    });
    await client.listOrderReturns("o1");
    await client.createOrderReturn("o1", { items: [{ fulfillment_item_id: "i1", quantity: 2 }], memo: "too small" }, "once");
    await client.listReturnReasons();
    expect(calls.map((c) => `${c.init.method} ${c.url.pathname}`)).toEqual([
      "GET /api/v1/store/orders/o1/returns",
      "POST /api/v1/store/orders/o1/returns",
      "GET /api/v1/store/return_reasons",
    ]);
    expect(header(calls[0].init, "authorization")).toBe("Bearer access");
    expect(header(calls[1].init, "authorization")).toBe("Bearer access");
    expect(header(calls[1].init, "idempotency-key")).toBe("once");
    expect(JSON.parse(calls[1].init.body as string)).toEqual({ items: [{ fulfillment_item_id: "i1", quantity: 2 }], memo: "too small" });
    expect(header(calls[2].init, "authorization")).toBeUndefined();
  });

  it("asks for the pickup locations that can supply a cart", async () => {
    const { client, calls } = recorder();
    await client.listPickupLocations("m", { id: "c", token: "t" });
    expect(calls[0].url.pathname).toBe("/api/v1/store/delivery_methods/m/pickup_locations");
    expect(calls[0].url.searchParams.get("cart_id")).toBe("c");
    expect(header(calls[0].init, "x-ecom-cart-token")).toBe("t");
  });

  it("checks a download link with HEAD and uses it once", async () => {
    const check = recorder(() => new Response(null, { status: 200 }));
    await check.client.checkDigitalLink("a.b");
    expect(check.calls[0].init.method).toBe("HEAD");
    expect(header(check.calls[0].init, "x-ecom-api-key")).toBe("pk_test");
    await expect(recorder(() => new Response(null, { status: 403 })).client.checkDigitalLink("a.b")).rejects.toMatchObject({ code: "digital_link_unavailable" });

    const answers = [new Response(null, { status: 302, headers: { location: "https://public.test/files/private/x.y" } }), new Response("file")];
    const use = recorder(() => answers.shift()!);
    expect(await (await use.client.downloadDigitalLink("a.b")).text()).toBe("file");
    expect(use.calls[0].init.redirect).toBe("manual");
    expect(use.calls[1].url.href).toBe("http://kernel.test/files/private/x.y");
    expect(use.calls[1].init.headers).toBeUndefined();

    const down = recorder(() => new Response(null, { status: 503 }));
    await expect(down.client.downloadDigitalLink("a.b")).rejects.toMatchObject({ status: 503 });
    expect(down.calls).toHaveLength(1);

    let reads = 0;
    const flaky = recorder(() => {
      const call = flaky.calls.length - 1;
      if (call === 0) return new Response(null, { status: 302, headers: { location: "/files/private/x.y" } });
      if (call === 1) return new Response(null, { status: 503 });
      reads++;
      return new Response("file");
    });
    await expect(flaky.client.downloadDigitalLink("a.b")).rejects.toMatchObject({ code: "invalid_response" });
    expect(await (await flaky.client.downloadDigitalLink("a.b")).text()).toBe("file");
    expect(flaky.calls.filter((c) => c.url.pathname.includes("/digital_links/"))).toHaveLength(1);
    expect(reads).toBe(1);

    // A second failed read keeps the signed link, and only an expired link asks for a new download.
    let outage = true;
    let expired = false;
    const twice = recorder(() => {
      const path = twice.calls.at(-1)!.url.pathname;
      if (path.includes("/digital_links/")) return new Response(null, { status: 302, headers: { location: "/files/private/x.y" } });
      if (outage) return new Response(null, { status: 503 });
      if (expired) {
        expired = false;
        return new Response(null, { status: 403 });
      }
      return new Response("file");
    });
    const spent = () => twice.calls.filter((c) => c.url.pathname.includes("/digital_links/")).length;
    await expect(twice.client.downloadDigitalLink("a.b")).rejects.toMatchObject({ code: "invalid_response" });
    await expect(twice.client.downloadDigitalLink("a.b")).rejects.toMatchObject({ code: "invalid_response" });
    expect(spent()).toBe(1);
    expired = true;
    outage = false;
    expect(await (await twice.client.downloadDigitalLink("a.b")).text()).toBe("file");
    expect(spent()).toBe(2);
    const odd = recorder(() => new Response(null, { status: 302, headers: { location: "/api/v1/admin/me" } }));
    await expect(odd.client.downloadDigitalLink("a.b")).rejects.toMatchObject({ code: "invalid_response" });
    expect(odd.calls).toHaveLength(1);
  });

  it("uses only routes declared by the Store OpenAPI document", async () => {
    const { client, calls } = recorder();
    const auth = { id: ":id", token: "t" };
    await Promise.all([
      client.getStore(),
      client.listProducts(),
      client.getProduct(":id_or_slug"),
      client.listProductFilters(),
      client.listCategories(),
      client.getCategory(":id_or_permalink"),
      client.listDeliveryMethods(),
      client.createCart(),
      client.listCarts(),
      client.getCart(auth),
      client.updateCart(auth, {}),
      client.selectDeliveryRate(auth, ":fulfillment_id", "r"),
      client.applyDiscountCode(auth, "x"),
      client.removeDiscountCode(auth, ":code"),
      client.addItem(auth, "v", 1),
      client.updateItem(auth, ":item_id", 1),
      client.removeItem(auth, ":item_id"),
      client.listPaymentMethods(auth),
      client.createPayment(auth, "m"),
      client.createPaymentSession(auth, "m", "https://shop.test"),
      client.getPaymentSession(auth, ":session_id"),
      client.completePaymentSession(auth, ":session_id", {}),
      client.completeCart(auth, "1.00"),
      client.getOrder(":id", "t"),
      client.cancelOrder(":id", "t"),
      client.associateCart(auth),
      client.register({ email: "a@b.co", password: "x" }),
      client.login("a@b.co", "x"),
      client.refreshSession("r"),
      client.logout("r"),
      client.requestPasswordReset("a@b.co"),
      client.completePasswordReset("t", "x"),
      client.getCustomer(),
      client.listAddresses(),
      client.createAddress({ city: "C", country_code: "US" }),
      client.updateAddress(":id", { city: "C", country_code: "US" }),
      client.deleteAddress(":id"),
      client.listOrders(),
      client.getCustomerOrder(":id"),
      client.listPickupLocations(":id", auth),
      client.listDigitalLinks(),
      client.applyStoreCredit(auth),
      client.removeStoreCredit(auth),
      client.listGiftCards(),
      client.listStoreCredits(),
      client.listOrderReturns(":id"),
      client.createOrderReturn(":id", { items: [{ fulfillment_item_id: "i", quantity: 1 }] }),
      client.listReturnReasons(),
      client.checkDigitalLink(":token"),
      client.downloadDigitalLink(":token").catch(() => undefined),
    ]);
    const paths = openapi.paths as Record<string, Record<string, unknown>>;
    for (const { url, init } of calls) {
      const path = decodeURIComponent(url.pathname).replace(/:(\w+)/g, "{$1}");
      expect(paths[path]?.[init.method!.toLowerCase()], `${init.method} ${path}`).toBeDefined();
    }
    const methods = Object.values(client).filter((value) => typeof value === "function");
    expect(calls).toHaveLength(methods.length);
  });
});
