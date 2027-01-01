"use client";

import { useState } from "react";
import type { ProductDetail, Variant } from "@ecom/sdk/types";
import { QuantityPicker } from "@/components/cart/quantity";
import { Badge, Banner, Button, inputClass } from "@/components/ui";
import { useCart } from "@/contexts/cart";
import { useStore } from "@/contexts/store";
import { errorCopy } from "@/i18n";
import { formatMoney } from "@/lib/utils/money";
import { initialVariant, purchasable, variantWith } from "@/lib/utils/variants";
import { ProductImage } from "./product-image";

export function ProductDetails({
  product,
  variantId,
  inclusive,
  hidden,
  signInHref,
  breaks,
  minimum = 1,
}: {
  product: ProductDetail;
  variantId?: string;
  inclusive?: boolean;
  hidden?: boolean;
  signInHref?: string;
  breaks?: { min_quantity: number; amount: string; currency: string }[];
  minimum?: number;
}) {
  const { locale, t } = useStore();
  const { addItem, pending, error } = useCart();
  const [variant, setVariant] = useState(() => initialVariant(product, variantId));
  const [quantity, setQuantity] = useState(minimum);
  const source = `add:${variant?.id}`;
  const addError = error?.source === source ? error : null;

  const select = (next: Variant) => {
    setVariant(next);
    const url = new URL(window.location.href);
    url.searchParams.set("variant", next.id);
    window.history.replaceState(null, "", url);
  };

  const available = purchasable(variant);
  const matrix =
    variant && product.option_types.length > 0 && product.variants.every((v) => v.option_value_ids.length === product.option_types.length);

  return (
    <div className="grid items-start gap-8 md:grid-cols-2">
      <Gallery product={product} />
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1>{product.name}</h1>
          {!hidden && variant?.price && (
            <p className="flex flex-wrap items-baseline gap-2">
              <span className="tabular-nums font-semibold">{formatMoney(variant.price.amount, variant.price.currency, locale)}</span>
              {inclusive && <span className="text-label text-muted">{t.product.inclTax}</span>}
            </p>
          )}
          {hidden && <p className="text-muted">{t.product.signInPrice}</p>}
          {minimum > 1 && <p className="text-label text-muted">{t.product.minimum(minimum)}</p>}
          {breaks && breaks.length > 0 && !hidden && (
            <table className="w-full max-w-sm text-left text-label" data-testid="price-breaks">
              <caption className="mb-2 text-left font-semibold">{t.product.breaks}</caption>
              <thead>
                <tr>
                  <th className="py-1">{t.product.quantity}</th>
                  <th className="py-1">{t.product.price}</th>
                </tr>
              </thead>
              <tbody>
                {breaks.map((row) => (
                  <tr key={row.min_quantity}>
                    <td className="py-1 tabular-nums">{row.min_quantity}+</td>
                    <td className="py-1 tabular-nums">{formatMoney(row.amount, row.currency, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="flex flex-wrap gap-2">
            {hidden ? (
              <Badge>{t.product.signInPrice}</Badge>
            ) : !variant?.price ? (
              <Badge>{t.product.unavailable}</Badge>
            ) : available ? (
              <Badge success>{t.product.inStock}</Badge>
            ) : (
              <Badge>{variant.in_stock ? t.product.unavailable : t.product.outOfStock}</Badge>
            )}
            {product.digital && <Badge>{t.product.digital}</Badge>}
          </div>
        </div>

        {matrix ? (
          product.option_types.map((type) => (
            <fieldset key={type.id} className="flex flex-col gap-2">
              <legend className="mb-2 text-label font-semibold">{type.label}</legend>
              <div className="flex flex-wrap gap-2">
                {type.values.map((value) => {
                  const target = variantWith(product, variant, type, value.id);
                  const chosen = variant.option_value_ids.includes(value.id);
                  return (
                    <button
                      key={value.id}
                      type="button"
                      aria-pressed={chosen}
                      disabled={!target}
                      onClick={() => target && select(target)}
                      className={`min-h-11 min-w-11 cursor-pointer rounded-md border px-4 disabled:cursor-not-allowed disabled:opacity-40 ${chosen ? "border-foreground bg-foreground text-white" : "border-border bg-surface"}`}
                    >
                      {value.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))
        ) : (
          variant &&
          product.variants.length > 1 && (
            <div className="flex flex-col gap-2">
              <label htmlFor="variant" className="text-label font-semibold">
                {t.product.variant}
              </label>
              <select
                id="variant"
                className={inputClass}
                value={variant.id}
                onChange={(event) => select(product.variants.find((v) => v.id === event.target.value)!)}
              >
                {product.variants.map((v, i) => (
                  <option key={v.id} value={v.id}>
                    {v.options_text || v.sku || `${t.product.variant} ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )
        )}

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          {hidden && signInHref ? (
            <a href={signInHref} className="inline-flex min-h-11 items-center font-semibold underline">
              {t.product.signInPrice}
            </a>
          ) : (
            <>
              <QuantityPicker value={quantity} onChange={setQuantity} disabled={!available} min={minimum} />
              <Button
                variant="primary"
                className="w-full sm:w-auto sm:min-w-48"
                disabled={!available || pending !== null}
                onClick={() => variant && addItem(variant.id, quantity)}
              >
                {pending === source ? t.product.adding : t.product.add}
              </Button>
            </>
          )}
        </div>
        {addError && <Banner>{errorCopy(t, addError.code)}</Banner>}
        {product.description && <p className="break-words whitespace-pre-line">{product.description}</p>}
        {variant?.sku && (
          <p className="truncate text-label text-muted">
            {t.product.sku}: {variant.sku}
          </p>
        )}
      </div>
    </div>
  );
}

function Gallery({ product }: { product: ProductDetail }) {
  const { t } = useStore();
  const media = [...product.media].sort((a, b) => a.position - b.position);
  const [index, setIndex] = useState(0);
  const shown = media[index];
  return (
    <section aria-label={t.product.gallery} className="flex min-w-0 flex-col gap-2">
      <ProductImage src={shown?.original_url ?? product.thumbnail_url} alt={shown?.alt || product.name} name={product.name} />
      {media.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {media.map((item, i) => (
            <button
              key={item.id}
              type="button"
              aria-label={t.product.showImage(i + 1)}
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
              className={`size-16 cursor-pointer overflow-hidden rounded-md border-2 ${i === index ? "border-foreground" : "border-transparent"}`}
            >
              <img src={item.original_url} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
