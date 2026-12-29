import type { Cart, Payment, PaymentMethod, Requirement } from "@ecom/sdk/types";

export type CheckoutSection = "cart" | "contact" | "address" | "delivery" | "payment";

const TARGETS: Record<string, CheckoutSection> = {
  line_items_required: "cart",
  order_minimum_not_met: "cart",
  not_available_in_market: "cart",
  out_of_stock: "cart",
  discontinued: "cart",
  quantity_rule_violated: "cart",
  not_orderable: "cart",
  email_required: "contact",
  ship_address_required: "address",
  ship_address_outside_market: "address",
  delivery_method_required: "delivery",
  pickup_point_required: "delivery",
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

/** Only the bundled offline adapter is offered. */
export const offlineMethod = (methods: PaymentMethod[]) =>
  methods.find(
    (m) => !m.session_required && !m.source_required && (m.storefront_adapter === "offline" || m.storefront_adapter === null),
  );
