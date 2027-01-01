import "server-only";
import type * as T from "./types";

export type * from "./types";

export interface StoreClientOptions {
  baseUrl: string;
  apiKey: string;
  /** Trade channel code sent as `X-Ecom-Channel` when the key is not bound. */
  channel?: string;
  fetch?: typeof fetch;
  /** Resolves the shopper's address for each call, so one shared client can serve every request. */
  buyerIp?: () => Promise<string | undefined>;
  /** Resolves the signed-in customer's access token for purchase and account calls. */
  accessToken?: (owner?: string) => Promise<string | undefined>;
  /** Answers a rejected access token with a fresh one, so the call is retried once. */
  refreshAccess?: (rejected: string) => Promise<string | undefined>;
}

/** Credentials and scope for calls about one guest cart. */
export interface CartAuth {
  id: string;
  token: string;
  idempotencyKey?: string;
  /** The customer session this cart belongs to. */
  owner?: string;
}

export interface ProductQuery {
  search?: string;
  categoryId?: string;
  cursor?: string;
  companyId?: string;
  priceGte?: string;
  priceLte?: string;
  /** Send the signed-in customer's token so catalog prices follow membership. */
  customer?: boolean;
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
  /** Whether the call needs the customer's access token. */
  customer?: boolean;
  owner?: string;
  buyerIp?: string;
}

const seg = encodeURIComponent;

export class StoreClient {
  readonly #base: string;
  readonly #apiKey: string;
  readonly #channel?: string;
  readonly #fetch: typeof fetch;
  readonly #buyerIp: StoreClientOptions["buyerIp"];
  readonly #accessToken: StoreClientOptions["accessToken"];
  readonly #refreshAccess: StoreClientOptions["refreshAccess"];
  /** Signed file URLs of downloads already spent, kept until shortly before they expire. */
  readonly #signed = new Map<string, { url: string; expires: number }>();

  constructor(options: StoreClientOptions) {
    this.#base = `${options.baseUrl.replace(/\/+$/, "")}/api/v1/store`;
    this.#apiKey = options.apiKey;
    this.#channel = options.channel;
    this.#fetch = options.fetch ?? fetch;
    this.#buyerIp = options.buyerIp;
    this.#accessToken = options.accessToken;
    this.#refreshAccess = options.refreshAccess;
  }

  async request<R>(method: Method, path: string, call: Call = {}): Promise<R> {
    // The kernel ignores Idempotency-Key here, and a repeated refresh would revoke the session.
    const auth = path.startsWith("/auth/");
    const bearer = !auth && (call.customer || call.owner) ? await this.#accessToken?.(call.owner) : undefined;
    if (call.owner && !bearer) throw new StoreApiError(401, "invalid_token", "The session ended");
    const idempotencyKey = method === "GET" ? undefined : (call.idempotencyKey ?? crypto.randomUUID());
    const send = (access?: string) => this.#send<R>(method, path, { ...call, idempotencyKey }, auth, access);
    try {
      return await send(bearer);
    } catch (error) {
      if (!bearer || !(error instanceof StoreApiError) || error.status !== 401 || error.code !== "invalid_token") throw error;
      const fresh = await this.#refreshAccess?.(bearer);
      if (fresh) return send(fresh);
      throw error;
    }
  }

  async #send<R>(method: Method, path: string, call: Call, auth: boolean, bearer?: string): Promise<R> {
    const read = method === "GET";
    const url = new URL(this.#base + path);
    for (const [key, value] of Object.entries(call.query ?? {})) {
      if (value) url.searchParams.set(key, value);
    }
    const headers: Record<string, string> = { accept: "application/json", "x-ecom-api-key": this.#apiKey };
    if (this.#channel) headers["x-ecom-channel"] = this.#channel;
    const buyerIp = call.buyerIp ?? (await this.#buyerIp?.());
    if (buyerIp) headers["x-ecom-buyer-ip"] = buyerIp;
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    if (call.token) headers["x-ecom-cart-token"] = call.token;
    if (call.idempotencyKey) headers["idempotency-key"] = call.idempotencyKey;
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
        if (attempt === 0 && !timedOut && !auth) continue;
        throw new StoreApiError(503, "network_error", "Store API is unreachable");
      }
      if (attempt === 0 && !auth && (response.status === 502 || response.status === 503)) continue;
      if (response.status === 204) return undefined as R;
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
      owner: auth.owner,
    });
  }

  getStore = () => this.request<T.Store>("GET", "/store");

  listProducts = (q: ProductQuery = {}) =>
    this.request<T.List<T.Product>>("GET", "/products", {
      query: {
        "filter[search][contains]": q.search,
        "filter[category_id][in]": q.categoryId,
        "filter[price][gte]": q.priceGte,
        "filter[price][lte]": q.priceLte,
        company_id: q.companyId,
        cursor: q.cursor,
      },
      customer: q.customer,
    });

  getProduct = (idOrSlug: string, q: Pick<ProductQuery, "companyId" | "customer"> = {}) =>
    this.request<T.ProductDetail>("GET", `/products/${seg(idOrSlug)}`, {
      query: { company_id: q.companyId },
      customer: q.customer,
    });

  listProductFilters = (q: ProductQuery = {}) =>
    this.request<T.ProductFilters>("GET", "/products/filters", {
      query: {
        "filter[search][contains]": q.search,
        "filter[category_id][in]": q.categoryId,
        company_id: q.companyId,
      },
      customer: q.customer,
    });

  listCategories = () => this.request<T.List<T.Category>>("GET", "/categories");

  /** Permalink separators are percent-encoded into one path segment. */
  getCategory = (idOrPermalink: string) => this.request<T.Category>("GET", `/categories/${seg(idOrPermalink)}`);

  listDeliveryMethods = (fulfillmentType?: T.FulfillmentType) =>
    this.request<T.List<T.DeliveryMethod>>("GET", "/delivery_methods", {
      query: { "filter[fulfillment_type][eq]": fulfillmentType },
    });

  listPickupLocations = (methodId: string, auth: CartAuth) =>
    this.request<T.List<T.PickupLocation>>("GET", `/delivery_methods/${seg(methodId)}/pickup_locations`, {
      query: { cart_id: auth.id },
      token: auth.token,
      owner: auth.owner,
    });

  createCart = (body: { company_id?: string; po_number?: string } = {}, idempotencyKey?: string, customer = false) =>
    this.request<T.CreatedCart>("POST", "/carts", { body, idempotencyKey, customer: customer || Boolean(body.company_id) });

  listCarts = () => this.request<T.List<T.Cart>>("GET", "/carts", { customer: true });

  getCart = (auth: CartAuth) => this.#cart<T.Cart>("GET", auth);

  updateCart = (auth: CartAuth, patch: T.CartUpdate) =>
    patch.shipping_address_id
      ? this.request<T.Cart>("PATCH", `/carts/${seg(auth.id)}`, { body: patch, token: auth.token, idempotencyKey: auth.idempotencyKey, owner: auth.owner, customer: true })
      : this.#cart<T.Cart>("PATCH", auth, "", patch);

  associateCart = (auth: CartAuth) =>
    this.request<T.Cart>("POST", `/carts/${seg(auth.id)}/associate`, { body: {}, token: auth.token, idempotencyKey: auth.idempotencyKey, owner: auth.owner, customer: true });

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

  createPayment = (auth: CartAuth, paymentMethodId: string, expectedAmountDue?: T.Decimal) =>
    this.#cart<Omit<T.Payment, "outcome_unknown" | "payment_method">>("POST", auth, "/payments", {
      payment_method_id: paymentMethodId,
      ...(expectedAmountDue === undefined ? {} : { expected_amount_due: expectedAmountDue }),
    });

  createPaymentSession = (auth: CartAuth, paymentMethodId: string, returnUrl: string, expectedAmountDue?: T.Decimal) =>
    this.#cart<T.PaymentSession>("POST", auth, "/payment_sessions", {
      payment_method_id: paymentMethodId,
      return_url: returnUrl,
      ...(expectedAmountDue === undefined ? {} : { expected_amount_due: expectedAmountDue }),
    });

  getPaymentSession = (auth: CartAuth, sessionId: string) =>
    this.#cart<T.PaymentSession>("GET", auth, `/payment_sessions/${seg(sessionId)}`);

  completePaymentSession = (auth: CartAuth, sessionId: string, clientData: Record<string, string>) =>
    this.#cart<T.PaymentSession>("POST", auth, `/payment_sessions/${seg(sessionId)}/complete`, { client_data: clientData });

  completeCart = (auth: CartAuth, expectedTotal: T.Decimal, expectedAmountDue?: T.Decimal) =>
    this.#cart<T.Completed>("POST", auth, "/complete", {
      expected_total: expectedTotal,
      ...(expectedAmountDue === undefined ? {} : { expected_amount_due: expectedAmountDue }),
    });

  applyStoreCredit = (auth: CartAuth) => this.#cart<T.Cart>("POST", auth, "/store_credits");

  removeStoreCredit = (auth: CartAuth) => this.#cart<T.Cart>("DELETE", auth, "/store_credits");

  getOrder = (id: string, token: string, owner?: string) => this.request<T.Order>("GET", `/orders/${seg(id)}`, { token, owner });

  cancelOrder = (id: string, token: string, idempotencyKey?: string, owner?: string) =>
    this.request<T.Order>("POST", `/orders/${seg(id)}/cancel`, { body: {}, token, idempotencyKey, owner });

  register = (body: T.RegisterRequest) => this.request<T.Session>("POST", "/auth/register", { body });

  login = (email: string, password: string) => this.request<T.Session>("POST", "/auth/login", { body: { email, password } });

  refreshSession = (refreshToken: string, buyerIp?: string) =>
    this.request<T.Session>("POST", "/auth/refresh", { body: { refresh_token: refreshToken }, buyerIp });

  logout = (refreshToken: string) => this.request<void>("POST", "/auth/logout", { body: { refresh_token: refreshToken } });

  requestPasswordReset = (email: string) => this.request<{ message: string }>("POST", "/auth/password_resets", { body: { email } });

  completePasswordReset = (token: string, password: string) =>
    this.request<T.Session>("POST", "/auth/password_resets/complete", { body: { token, password } });

  #me<R>(method: Method, suffix = "", call: Call = {}) {
    return this.request<R>(method, `/customers/me${suffix}`, { ...call, customer: true });
  }

  getCustomer = () => this.#me<T.Customer>("GET");

  listAddresses = () => this.#me<T.List<T.SavedAddress>>("GET", "/addresses");

  createAddress = (body: T.SavedAddressInput, idempotencyKey?: string) =>
    this.#me<T.SavedAddress>("POST", "/addresses", { body, idempotencyKey });

  updateAddress = (id: string, body: T.SavedAddressInput) => this.#me<T.SavedAddress>("PATCH", `/addresses/${seg(id)}`, { body });

  deleteAddress = (id: string) => this.#me<void>("DELETE", `/addresses/${seg(id)}`);

  listOrders = (q: { cursor?: string; limit?: number } = {}) =>
    this.#me<T.List<T.OrderSummary>>("GET", "/orders", { query: { cursor: q.cursor, limit: q.limit?.toString() } });

  getCustomerOrder = (id: string) => this.#me<T.Order>("GET", `/orders/${seg(id)}`);

  listDigitalLinks = () => this.#me<T.List<T.DigitalLink>>("GET", "/digital_links");

  listGiftCards = (q: { cursor?: string; limit?: number } = {}) =>
    this.#me<T.List<T.GiftCardBalance>>("GET", "/gift_cards", { query: { cursor: q.cursor, limit: q.limit?.toString() } });

  listStoreCredits = (q: { cursor?: string; limit?: number } = {}) =>
    this.#me<T.List<T.StoreCreditBalance>>("GET", "/store_credits", { query: { cursor: q.cursor, limit: q.limit?.toString() } });

  listOrderReturns = (id: string) =>
    this.request<T.List<T.OrderReturn>>("GET", `/orders/${seg(id)}/returns`, { customer: true });

  createOrderReturn = (id: string, body: T.ReturnRequest, idempotencyKey?: string) =>
    this.request<T.OrderReturn>("POST", `/orders/${seg(id)}/returns`, { body, idempotencyKey, customer: true });

  listReturnReasons = () => this.request<T.List<T.ReturnReason>>("GET", "/return_reasons");

  async #link(method: "HEAD" | "GET", token: string): Promise<Response> {
    const headers: Record<string, string> = { "x-ecom-api-key": this.#apiKey };
    const buyerIp = await this.#buyerIp?.();
    if (buyerIp) headers["x-ecom-buyer-ip"] = buyerIp;
    let response: Response;
    try {
      // A GET uses up one download, so it is never retried.
      response = await this.#fetch(new URL(`${this.#base}/digital_links/${seg(token)}`), {
        method,
        headers,
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new StoreApiError(503, "network_error", "Store API is unreachable");
    }
    if (response.status === 403) throw new StoreApiError(403, "digital_link_unavailable", "This download link is unavailable");
    return response;
  }

  /** Checks that a download link can be used without using it. */
  checkDigitalLink = async (token: string): Promise<void> => {
    const response = await this.#link("HEAD", token);
    if (response.status !== 200) throw new StoreApiError(response.status, "internal_error", `Store API answered ${response.status}`);
  };

  /** Uses one download and returns the file it opens. */
  downloadDigitalLink = async (token: string): Promise<Response> => {
    const unread = () => new StoreApiError(502, "invalid_response", "The file could not be read");
    const kept = this.#signed.get(token);
    if (kept && kept.expires > Date.now()) {
      const file = await this.#file(new URL(kept.url));
      if (file.ok) {
        this.#signed.delete(token);
        return file.response!;
      }
      // The kernel already spent this download. Only an expired signed link earns a new one.
      if (!file.expired) throw unread();
    }
    this.#signed.delete(token);
    const response = await this.#link("GET", token);
    if (response.status !== 302) throw new StoreApiError(response.ok ? 502 : response.status, "internal_error", `Store API answered ${response.status}`);
    const origin = new URL(this.#base).origin;
    const location = response.headers.get("location") ?? "";
    const path = URL.canParse(location, origin) ? new URL(location, origin).pathname : "";
    // Only the kernel's own private file route is followed.
    if (!/^\/files\/private\/[\w.-]+$/.test(path)) throw new StoreApiError(502, "invalid_response", "Store API sent an unexpected download");
    const url = new URL(path, origin).href;
    // The kernel already spent the download, so a retry reads the signed file again.
    if (this.#signed.size >= 1000) this.#signed.clear();
    this.#signed.set(token, { url, expires: Date.now() + 4 * 60_000 });
    const file = await this.#file(new URL(url));
    if (!file.ok) throw unread();
    this.#signed.delete(token);
    return file.response!;
  };

  async #file(url: URL): Promise<{ ok: boolean; expired: boolean; response?: Response }> {
    const file = await this.#fetch(url, { method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30_000) })
      .catch(() => undefined);
    if (!file?.ok) return { ok: false, expired: file?.status === 403 };
    return { ok: true, expired: false, response: new Response(await file.arrayBuffer(), { headers: file.headers }) };
  }
}
