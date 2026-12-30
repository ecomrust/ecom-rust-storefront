import { describe, expect, it } from "vitest";
import { paymentLabel } from "@/components/order/payment-label";

const payment = (name: string) => ({
  id: "p", payment_method_id: "m", status: "completed", amount: "10.00", currency: "USD",
  outcome_unknown: false, payment_method: { id: "m", name },
});

describe("paymentLabel", () => {
  it("labels a stored-value payment Gift card when a gift card paid the order", () => {
    expect(paymentLabel({ gift_card_total: "10.00", store_credit_total: "0.00" }, payment("Store credit"), "Gift card")).toBe("Gift card");
    expect(paymentLabel({ gift_card_total: "10.00", store_credit_total: "0.00" }, payment("Pay later"), "Gift card")).toBe("Pay later");
  });

  it("keeps Store credit when store credit paid the order", () => {
    expect(paymentLabel({ gift_card_total: "0.00", store_credit_total: "15.00" }, payment("Store credit"), "Gift card")).toBe("Store credit");
  });
});
