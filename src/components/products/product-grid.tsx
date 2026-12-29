import Link from "next/link";
import type { Product } from "@ecom/sdk/types";
import { Badge, Money } from "@/components/ui";
import type { Messages } from "@/i18n";
import { formatMoney } from "@/lib/utils/money";
import { productPath } from "@/lib/utils/paths";
import { ProductImage } from "./product-image";

export function ProductGrid({ products, base, locale, t }: { products: Product[]; base: string; locale: string; t: Messages }) {
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {products.map((product) => (
        <li key={product.id} className="min-w-0">
          <Link
            href={`${base}${productPath(product.slug)}`}
            data-testid="product-card"
            className="flex h-full flex-col gap-2 rounded-lg border border-border bg-surface p-4 hover:border-foreground/40"
          >
            <ProductImage src={product.thumbnail_url} alt={product.name} name={product.name} />
            <h2 className="line-clamp-2 break-words">{product.name}</h2>
            {product.price ? (
              <Money>{formatMoney(product.price.amount, product.price.currency, locale)}</Money>
            ) : (
              <Badge>{t.product.unavailable}</Badge>
            )}
            {product.price && !product.in_stock && <Badge>{t.product.outOfStock}</Badge>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
