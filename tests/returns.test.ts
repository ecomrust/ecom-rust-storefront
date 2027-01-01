import { describe, expect, it } from "vitest";
import type { Order, OrderReturn } from "@ecom/sdk/types";
import { returnableItems } from "@/lib/returns";

const order = {
  fulfillments: [{
    id: "f",
    status: "fulfilled",
    items: [
      { id: "a", line_item_id: "l", variant_id: "v", name: "Shirt", quantity: 3, status: "shipped" },
      { id: "b", line_item_id: "m", variant_id: "w", name: "Hat", quantity: 1, status: "on_hand" },
    ],
  }],
} as Order;

const pending = {
  status: "requested",
  lines: [{ fulfillment_item_id: "a", quantity: 1 }],
} as OrderReturn;

describe("returnableItems", () => {
  it("subtracts units on returns that are not canceled", () => {
    expect(returnableItems(order, [pending])).toEqual([{ id: "a", name: "Shirt", quantity: 2 }]);
  });

  it("puts canceled return units back", () => {
    expect(returnableItems(order, [{ ...pending, status: "canceled" }])).toEqual([{ id: "a", name: "Shirt", quantity: 3 }]);
  });

  it("ignores items that have not shipped", () => {
    expect(returnableItems({ ...order, fulfillments: [{ ...order.fulfillments![0], status: "unfulfilled" }] }, [])).toEqual([]);
  });
});
