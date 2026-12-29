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
