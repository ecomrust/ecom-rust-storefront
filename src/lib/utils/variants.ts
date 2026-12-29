import type { OptionType, ProductDetail, Variant } from "@ecom/sdk/types";

export function initialVariant(product: ProductDetail, wanted?: string): Variant | undefined {
  const byId = (id?: string | null) => product.variants.find((v) => v.id === id);
  return (
    byId(wanted) ??
    byId(product.default_variant_id) ??
    product.variants.find((v) => v.purchasable) ??
    product.variants[0]
  );
}

/**
 * The variant that swaps one option value and keeps the rest. In a sparse matrix it falls back to
 * the closest variant with that value, preferring purchasable ones.
 */
export function variantWith(product: ProductDetail, current: Variant, type: OptionType, valueId: string) {
  const replaced = new Set(type.values.map((v) => v.id));
  const wanted = [...current.option_value_ids.filter((id) => !replaced.has(id)), valueId];
  const exact = product.variants.find(
    (v) => v.option_value_ids.length === wanted.length && wanted.every((id) => v.option_value_ids.includes(id)),
  );
  if (exact) return exact;
  const score = (v: Variant) => v.option_value_ids.filter((id) => wanted.includes(id)).length * 2 + (purchasable(v) ? 1000 : 0);
  return product.variants.filter((v) => v.option_value_ids.includes(valueId)).sort((a, b) => score(b) - score(a))[0];
}

export const purchasable = (variant: Variant | undefined) => Boolean(variant?.price && variant.purchasable && variant.in_stock);
