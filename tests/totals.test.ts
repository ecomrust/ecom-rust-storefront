import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Totals } from "@ecom/sdk/types";
import { OrderTotals, totalsRows } from "@/components/order/totals";
import { en } from "@/i18n/en";
import { toMinor } from "@/lib/utils/money";

const plain: Totals = {
  currency: "USD", item_total: "20.00", delivery_total: "5.00", discount_total: "0.00", fee_total: "0.00",
  included_tax_total: "0.00", additional_tax_total: "0.00", total: "25.00", amount_due: "25.00",
  discounts: [], fees: [], tax_lines: [],
};
const typed: Totals = {
  ...plain,
  discount_total: "2.00", fee_total: "1.25", additional_tax_total: "2.30", total: "26.55", amount_due: "26.55",
  discounts: [{ id: "d", label: "Promotion (Ten)", amount: "2.00" }],
  fees: [{ id: "f", label: "Handling", amount: "1.25" }],
  tax_lines: [{ id: "t", name: "Sales 10%", rate: "0.1", amount: "2.30", included: false }],
};
const html = (totals: Totals) => renderToStaticMarkup(createElement(OrderTotals, { totals, locale: "en", t: en }));

describe("OrderTotals", () => {
  it("lists signed rows that add up to the total", () => {
    const rows = totalsRows(typed, en);
    expect(rows.map((r) => r.label)).toEqual(["Subtotal", "Promotion (Ten)", "Handling", "Delivery", "Sales 10%"]);
    expect(rows.reduce((sum, r) => sum + toMinor(r.amount), 0n)).toBe(toMinor(typed.total));
    expect(html(typed)).toContain("−$2.00");
    expect(html(typed)).toContain("Amount due");
  });

  it("notes included tax and shows stored value and the remaining balance", () => {
    const inclusive: Totals = {
      ...plain, included_tax_total: "2.27", gift_card_total: "10.00", store_credit_total: "0.00", amount_due: "15.00",
      tax_lines: [{ id: "t", name: "VAT", rate: "0.1", amount: "2.27", included: true }],
    };
    expect(totalsRows(inclusive, en).map((r) => r.label)).toEqual(["Subtotal", "Delivery"]);
    const out = html(inclusive);
    expect(out).toContain("Includes $2.27 tax");
    expect(out).toContain("Gift card applied");
    expect(out).not.toContain("Store credit applied");
    expect(out).toContain("$15.00");
  });

  it("explains totals without adjustments and hides a zero balance", () => {
    const out = html({ ...plain, amount_due: "0.00" });
    expect(out).toContain("No discounts, fees, or taxes apply yet.");
    expect(out).not.toContain("Amount due");
  });
});
