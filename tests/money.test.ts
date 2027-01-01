import { describe, expect, it } from "vitest";
import { amountDueBeforePayment, fromMinor, toMinor } from "@/lib/utils/money";

describe("amount due", () => {
  it("keeps two decimal places so a changed total still matches the kernel", () => {
    expect(fromMinor(toMinor("34.50"))).toBe("34.50");
    expect(amountDueBeforePayment({ total: "34.50", gift_card_total: "10.00", store_credit_total: "0.00" })).toBe("24.50");
  });
});
