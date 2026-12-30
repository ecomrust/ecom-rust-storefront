import type { Order, OrderReturn } from "@ecom/sdk/types";

export interface ReturnableItem {
  id: string;
  name: string;
  quantity: number;
}

/** Shipped or delivered units minus quantities on returns that are not canceled. */
export function returnableItems(order: Order, returns: OrderReturn[]): ReturnableItem[] {
  const taken = new Map<string, number>();
  for (const record of returns) {
    if (record.status === "canceled") continue;
    for (const line of record.lines) {
      taken.set(line.fulfillment_item_id, (taken.get(line.fulfillment_item_id) ?? 0) + line.quantity);
    }
  }
  const items: ReturnableItem[] = [];
  for (const fulfillment of order.fulfillments ?? []) {
    if (fulfillment.status !== "fulfilled" && fulfillment.status !== "delivered") continue;
    for (const item of fulfillment.items) {
      if (item.status !== "shipped" && item.status !== "returned") continue;
      const left = item.quantity - (taken.get(item.id) ?? 0);
      if (left > 0) items.push({ id: item.id, name: item.name, quantity: left });
    }
  }
  return items;
}

export function returnItemName(order: Order, fulfillmentItemId: string): string {
  for (const fulfillment of order.fulfillments ?? []) {
    const item = fulfillment.items.find((row) => row.id === fulfillmentItemId);
    if (item) return item.name;
  }
  return fulfillmentItemId;
}
