import { describe, expect, it } from "vitest";
import { StoreApiError, StoreClient } from "@ecom/sdk";
import openapi from "../sdk/typescript/openapi.json";

function recorder(respond: () => Response = () => Response.json({})) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const client = new StoreClient({
    baseUrl: "http://kernel.test/",
    apiKey: "pk_test",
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

  it("uses only routes declared by the Store OpenAPI document", async () => {
    const { client, calls } = recorder();
    const auth = { id: ":id", token: "t" };
    await Promise.all([
      client.getStore(),
      client.listProducts(),
      client.getProduct(":id_or_slug"),
      client.listCategories(),
      client.getCategory(":id_or_permalink"),
      client.listDeliveryMethods(),
      client.createCart(),
      client.getCart(auth),
      client.updateCart(auth, {}),
      client.addItem(auth, "v", 1),
      client.updateItem(auth, ":item_id", 1),
      client.removeItem(auth, ":item_id"),
      client.listPaymentMethods(auth),
      client.createPayment(auth, "m"),
      client.completeCart(auth, "1.00"),
      client.getOrder(":id", "t"),
      client.cancelOrder(":id", "t"),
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
