import type { Address, Cart } from "@ecom/sdk/types";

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

export interface CheckoutValues {
  email: string;
  address: AddressForm;
  delivery: string;
}

export type SavedSection = keyof CheckoutValues;
export const SAVED_SECTIONS: SavedSection[] = ["email", "address", "delivery"];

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
  if (section === "address") return JSON.stringify(cleanAddress(values.address));
  return values.delivery;
}

export function cartValues(cart: Cart): CheckoutValues {
  return {
    email: cart.email ?? "",
    address: cleanAddress(cart.shipping_address ?? {}),
    delivery: cart.delivery_method_id ?? "",
  };
}

export function sectionValid(section: SavedSection, values: CheckoutValues): boolean {
  if (section === "email") return emailValid(values.email);
  if (section === "address") return Object.keys(addressErrors(values.address)).length === 0;
  return Boolean(values.delivery);
}

export function unsavedSections(cart: Cart, values: CheckoutValues): SavedSection[] {
  const saved = cartValues(cart);
  return SAVED_SECTIONS.filter((section) => {
    if (section === "address" && !cart.shipping_address) return true;
    return sectionValue(section, saved) !== sectionValue(section, values);
  });
}

export function addressPatch(address: AddressForm) {
  const { address2, state_code, ...rest } = cleanAddress(address);
  return { ...rest, ...(address2 && { address2 }), ...(state_code && { state_code }) };
}

const INPUTS = new Set<string>(["email", "delivery_method_id", "payment_method_id", ...ADDRESS_FIELDS]);

/** Maps kernel `error.fields` paths onto checkout inputs. */
export function serverFieldErrors(fields: Record<string, string[]>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, messages] of Object.entries(fields)) {
    const input = path.replace(/^shipping_address\./, "");
    if (INPUTS.has(input) && messages.length) out[input] = messages.join(", ");
  }
  return out;
}
