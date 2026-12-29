import "server-only";
import type * as T from "./types";

export type * from "./types";

export interface StoreClientOptions {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
  /** Resolves the shopper's address for each call, so one shared client can serve every request. */
  buyerIp?: () => Promise<string | undefined>;
}

/** Credentials and scope for calls about one guest cart. */
export interface CartAuth {
  id: string;
  token: string;
  idempotencyKey?: string;
}

export interface ProductQuery {
  search?: string;
  categoryId?: string;
  cursor?: string;
}

export class StoreApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
    readonly fields: Record<string, string[]> = {},
  ) {
    super(message);
    this.name = "StoreApiError";
  }
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

interface Call {
  query?: Record<string, string | undefined>;
  body?: unknown;
  token?: string;
  idempotencyKey?: string;
}

const seg = encodeURIComponent;

export class StoreClient {
  readonly #base: string;
  readonly #apiKey: string;
  readonly #fetch: typeof fetch;
  readonly #buyerIp: StoreClientOptions["buyerIp"];

  constructor(options: StoreClientOptions) {
    this.#base = `${options.baseUrl.replace(/\/+$/, "")}/api/v1/store`;
    this.#apiKey = options.apiKey;
    this.#fetch = options.fetch ?? fetch;
    this.#buyerIp = options.buyerIp;
  }

  async request<R>(method: Method, path: string, call: Call = {}): Promise<R> {
    const read = method === "GET";
    const url = new URL(this.#base + path);
    for (const [key, value] of Object.entries(call.query ?? {})) {
      if (value) url.searchParams.set(key, value);
    }
    const headers: Record<string, string> = { accept: "application/json", "x-ecom-api-key": this.#apiKey };
    const buyerIp = await this.#buyerIp?.();
    if (buyerIp) headers["x-ecom-buyer-ip"] = buyerIp;
    if (call.token) headers["x-ecom-cart-token"] = call.token;
    if (!read) headers["idempotency-key"] = call.idempotencyKey ?? crypto.randomUUID();
    if (call.body !== undefined) headers["content-type"] = "application/json";
    const body = call.body === undefined ? undefined : JSON.stringify(call.body);

    // The same Idempotency-Key makes a retried write safe.
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await this.#fetch(url, {
          method,
          headers,
          body,
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(read ? 10_000 : 30_000),
        });
      } catch (error) {
        const timedOut = error instanceof DOMException && error.name === "TimeoutError";
        if (attempt === 0 && !timedOut) continue;
        throw new StoreApiError(503, "network_error", "Store API is unreachable");
      }
      if (attempt === 0 && (response.status === 502 || response.status === 503)) continue;
      const data = await response.json().catch(() => undefined);
      if (!response.ok) {
        const err = data?.error ?? {};
        throw new StoreApiError(
          response.status,
          err.code ?? "internal_error",
          err.message ?? `Store API answered ${response.status}`,
          err.details ?? {},
          err.fields ?? {},
        );
      }
      if (data === undefined) throw new StoreApiError(502, "invalid_response", "Store API sent an unreadable response");
      return data as R;
    }
  }

  #cart<R>(method: Method, auth: CartAuth, suffix = "", body?: unknown) {
    return this.request<R>(method, `/carts/${seg(auth.id)}${suffix}`, {
      body,
      token: auth.token,
      idempotencyKey: auth.idempotencyKey,
    });
  }

  getStore = () => this.request<T.Store>("GET", "/store");

  listProducts = (q: ProductQuery = {}) =>
    this.request<T.List<T.Product>>("GET", "/products", {
      query: {
        "filter[search][contains]": q.search,
        "filter[category_id][in]": q.categoryId,
        cursor: q.cursor,
      },
    });

  getProduct = (idOrSlug: string) => this.request<T.ProductDetail>("GET", `/products/${seg(idOrSlug)}`);

  listCategories = () => this.request<T.List<T.Category>>("GET", "/categories");

  /** Permalink separators are percent-encoded into one path segment. */
  getCategory = (idOrPermalink: string) => this.request<T.Category>("GET", `/categories/${seg(idOrPermalink)}`);

  listDeliveryMethods = (fulfillmentType?: T.FulfillmentType) =>
    this.request<T.List<T.DeliveryMethod>>("GET", "/delivery_methods", {
      query: { "filter[fulfillment_type][eq]": fulfillmentType },
    });

  createCart = (idempotencyKey?: string) => this.request<T.CreatedCart>("POST", "/carts", { body: {}, idempotencyKey });

  getCart = (auth: CartAuth) => this.#cart<T.Cart>("GET", auth);

  updateCart = (auth: CartAuth, patch: T.CartUpdate) => this.#cart<T.Cart>("PATCH", auth, "", patch);

  selectDeliveryRate = (auth: CartAuth, fulfillmentId: string, rateId: string) =>
    this.#cart<T.Cart>("PATCH", auth, `/fulfillments/${seg(fulfillmentId)}`, { selected_delivery_rate_id: rateId });

  applyDiscountCode = (auth: CartAuth, code: string) => this.#cart<T.Cart>("POST", auth, "/discount_codes", { code });

  removeDiscountCode = (auth: CartAuth, code: string) => {
    // A bare dot segment would resolve to another route; the kernel trims codes.
    const path = /^\.\.?$/.test(code) ? ` ${code}` : code;
    return this.#cart<T.Cart>("DELETE", auth, `/discount_codes/${seg(path)}`);
  };

  addItem = (auth: CartAuth, variantId: string, quantity: number) =>
    this.#cart<T.Cart>("POST", auth, "/items", { variant_id: variantId, quantity });

  updateItem = (auth: CartAuth, itemId: string, quantity: number) =>
    this.#cart<T.Cart>("PATCH", auth, `/items/${seg(itemId)}`, { quantity });

  removeItem = (auth: CartAuth, itemId: string) => this.#cart<T.Cart>("DELETE", auth, `/items/${seg(itemId)}`);

  listPaymentMethods = (auth: CartAuth) => this.#cart<T.List<T.PaymentMethod>>("GET", auth, "/payment_methods");

  createPayment = (auth: CartAuth, paymentMethodId: string) =>
    this.#cart<Omit<T.Payment, "outcome_unknown" | "payment_method">>("POST", auth, "/payments", {
      payment_method_id: paymentMethodId,
    });

  createPaymentSession = (auth: CartAuth, paymentMethodId: string, returnUrl: string) =>
    this.#cart<T.PaymentSession>("POST", auth, "/payment_sessions", { payment_method_id: paymentMethodId, return_url: returnUrl });

  getPaymentSession = (auth: CartAuth, sessionId: string) =>
    this.#cart<T.PaymentSession>("GET", auth, `/payment_sessions/${seg(sessionId)}`);

  completePaymentSession = (auth: CartAuth, sessionId: string, clientData: Record<string, string>) =>
    this.#cart<T.PaymentSession>("POST", auth, `/payment_sessions/${seg(sessionId)}/complete`, { client_data: clientData });

  completeCart = (auth: CartAuth, expectedTotal: T.Decimal) =>
    this.#cart<T.Completed>("POST", auth, "/complete", { expected_total: expectedTotal });

  getOrder = (id: string, token: string) => this.request<T.Order>("GET", `/orders/${seg(id)}`, { token });

  cancelOrder = (id: string, token: string, idempotencyKey?: string) =>
    this.request<T.Order>("POST", `/orders/${seg(id)}/cancel`, { body: {}, token, idempotencyKey });
}
