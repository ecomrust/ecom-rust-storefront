import type { Order, Payment } from "@ecom/sdk/types";
import { isZero } from "@/lib/utils/money";

/** The hidden stored-value method is named Store credit for both gift cards and store credit. */
export function paymentLabel(order: Pick<Order, "gift_card_total" | "store_credit_total">, payment: Payment, giftCard: string) {
  if (payment.payment_method.name !== "Store credit") return payment.payment_method.name;
  if (!isZero(order.gift_card_total || "0")) return giftCard;
  if (!isZero(order.store_credit_total || "0")) return payment.payment_method.name;
  return payment.payment_method.name;
}
