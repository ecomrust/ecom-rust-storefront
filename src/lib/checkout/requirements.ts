import type { Cart, Payment, PaymentMethod, Requirement } from "@ecom/sdk/types";

export type CheckoutSection = "cart" | "contact" | "address" | "delivery" | "payment";

const TARGETS: Record<string, CheckoutSection> = {
  line_items_required: "cart",
  order_minimum_not_met: "cart",
  not_available_in_market: "cart",
  out_of_stock: "cart",
  discontinued: "cart",
  quantity_rule_violated: "cart",
  quantity_below_catalog_rule: "cart",
  not_orderable: "cart",
  po_number_required: "contact",
  email_required: "contact",
  ship_address_required: "address",
  ship_address_outside_market: "address",
  delivery_method_required: "delivery",
  pickup_point_required: "delivery",
  pickup_location_required: "delivery",
  delivery_unavailable: "delivery",
  payment_required: "payment",
  payment_method_unavailable: "payment",
  gift_card_paid_with_balance: "payment",
};

export const sectionFor = ({ code }: Requirement): CheckoutSection => TARGETS[code] ?? "cart";

/** Requirements still open before Place order. `payment_required` is met by placing the order. */
export const openRequirements = (cart: Cart) => cart.requirements.filter((r) => r.code !== "payment_required");

export function cartProblems(cart: Cart) {
  return cart.requirements.filter((r) => sectionFor(r) === "cart" && r.code !== "line_items_required");
}

export function paymentState(payments: Payment[]): "unknown" | "processing" | undefined {
  if (payments.some((p) => p.outcome_unknown)) return "unknown";
  if (payments.some((p) => p.status === "processing")) return "processing";
  return undefined;
}

export const isHosted = (m: PaymentMethod) => m.session_required && !m.source_required && m.storefront_adapter === "redirect";

/** The offline and hosted redirect adapters this storefront can drive. */
export const offeredMethods = (methods: PaymentMethod[], hosted: boolean) =>
  methods.filter((m) => (!m.session_required && !m.source_required && m.storefront_adapter === "offline") || (hosted && isHosted(m)));

/** A payment page the browser may open: https, or plain http on the configured development origin. */
export function paymentRedirect(raw: unknown, devOrigin?: string): string | undefined {
  if (typeof raw !== "string" || !URL.canParse(raw)) return undefined;
  const url = new URL(raw);
  if (url.username || url.password) return undefined;
  if (url.protocol === "https:" || (url.protocol === "http:" && devOrigin && url.origin === devOrigin)) return url.href;
  return undefined;
}
