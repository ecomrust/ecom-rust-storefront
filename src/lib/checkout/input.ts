import type { Address, Cart, CartFulfillment } from "@ecom/sdk/types";

export const emailValid = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

export const ADDRESS_FIELDS = ["first_name", "last_name", "address1", "address2", "city", "state_code", "postal_code", "country_code"] as const;
export const REQUIRED_ADDRESS = ["first_name", "last_name", "address1", "city", "postal_code", "country_code"] as const;

export type AddressForm = Record<(typeof ADDRESS_FIELDS)[number], string>;

export function addressErrors(form: AddressForm): Partial<Record<keyof AddressForm, string>> {
  const errors: Partial<Record<keyof AddressForm, string>> = {};
  for (const field of REQUIRED_ADDRESS) if (!form[field].trim()) errors[field] = "required";
  const country = form.country_code.trim();
  if (country && !/^[a-z]{2}$/i.test(country)) errors.country_code = "country";
  return errors;
}

/** Chosen delivery rate id per fulfillment id; an empty string means none is chosen. */
export type DeliveryChoice = Record<string, string>;

export interface CheckoutValues {
  email: string;
  address: AddressForm;
  delivery: DeliveryChoice;
  /** Null ships. An empty string picks up without a chosen location. */
  pickup?: string | null;
}

const DESTINATION = new Set(["ship_address_required", "pickup_location_required", "delivery_method_required", "delivery_unavailable"]);

export const hasDigital = (cart: Cart) => cart.fulfillments.some((f) => f.fulfillment_type === "digital");

/** A mixed cart without an address also holds only its digital fulfillment, so the requirements decide. */
export const digitalOnly = (cart: Cart) =>
  cart.fulfillments.length > 0 &&
  cart.fulfillments.every((f) => f.fulfillment_type === "digital") &&
  !cart.requirements.some((r) => DESTINATION.has(r.code));

export const shipments = (cart: Cart): CartFulfillment[] =>
  cart.fulfillments.filter((f) => f.fulfillment_type !== "digital" && f.delivery_rates.length > 0);

/** Keeps each choice the cart still offers, falls back to the saved rate, and preselects a lone rate. */
export function deliveryChoice(cart: Cart, chosen: DeliveryChoice = {}): DeliveryChoice {
  return Object.fromEntries(
    shipments(cart).map((f) => {
      const kept = f.delivery_rates.some((rate) => rate.id === chosen[f.id]) ? chosen[f.id] : undefined;
      const lone = f.delivery_rates.length === 1 ? f.delivery_rates[0].id : "";
      return [f.id, kept ?? f.selected_delivery_rate_id ?? lone];
    }),
  );
}

/** The rates offered to the shopper, for spotting a change while an order is placed. */
export const offeredRates = (cart: Cart) =>
  JSON.stringify(shipments(cart).map((f) => [f.id, f.delivery_rates.map((rate) => [rate.id, rate.total])]));

export type SavedSection = keyof CheckoutValues;
export const SAVED_SECTIONS: SavedSection[] = ["email", "pickup", "address", "delivery"];

/** The sections this cart needs in the mode the form shows. */
export function neededSections(cart: Cart, values: CheckoutValues): SavedSection[] {
  if (digitalOnly(cart)) return ["email"];
  return values.pickup != null ? ["email", "pickup", "delivery"] : SAVED_SECTIONS;
}

const asciiLower = (value: string) => value.replace(/[A-Z]/g, (c) => c.toLowerCase());

const normalized = (field: keyof AddressForm, raw: string | null | undefined) => {
  const value = raw?.trim() ?? "";
  return field === "country_code" ? value.toUpperCase() : value;
};

/** The address in the shape the kernel stores and returns it. */
export const cleanAddress = (address: Partial<AddressForm> | Address) =>
  Object.fromEntries(ADDRESS_FIELDS.map((field) => [field, normalized(field, address[field])])) as AddressForm;

/** Comparable value of one section. */
export function sectionValue(section: SavedSection, values: CheckoutValues): string {
  if (section === "email") return asciiLower(values.email.trim());
  if (section === "pickup") return values.pickup ?? "ship";
  if (section === "address") return JSON.stringify(cleanAddress(values.address));
  return JSON.stringify(Object.entries(values.delivery).sort(([a], [b]) => a.localeCompare(b)));
}

export function cartValues(cart: Cart): CheckoutValues {
  return {
    email: cart.email ?? "",
    address: cleanAddress(cart.shipping_address ?? {}),
    delivery: Object.fromEntries(shipments(cart).map((f) => [f.id, f.selected_delivery_rate_id ?? ""])),
    pickup: cart.preferred_stock_location_id ?? (cart.requirements?.some((r) => r.code === "pickup_location_required") ? "" : null),
  };
}

export function sectionValid(section: SavedSection, values: CheckoutValues): boolean {
  if (section === "email") return emailValid(values.email);
  if (section === "pickup") return values.pickup !== "";
  if (section === "address") return Object.keys(addressErrors(values.address)).length === 0;
  const rates = Object.values(values.delivery);
  return rates.length > 0 && rates.every(Boolean);
}

export function unsavedSections(cart: Cart, values: CheckoutValues): SavedSection[] {
  const saved = cartValues(cart);
  return neededSections(cart, values).filter((section) => {
    if (section === "address" && !cart.shipping_address) return true;
    return sectionValue(section, saved) !== sectionValue(section, values);
  });
}

export function addressPatch(address: AddressForm) {
  const { address2, state_code, ...rest } = cleanAddress(address);
  return { ...rest, ...(address2 && { address2 }), ...(state_code && { state_code }) };
}

const INPUTS = new Set<string>(["email", "selected_delivery_rate_id", "payment_method_id", ...ADDRESS_FIELDS]);

/** Maps kernel `error.fields` paths onto checkout inputs. */
export function serverFieldErrors(fields: Record<string, string[]>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, messages] of Object.entries(fields)) {
    const input = path.replace(/^shipping_address\./, "");
    if (INPUTS.has(input) && messages.length) out[input] = messages.join(", ");
  }
  return out;
}
