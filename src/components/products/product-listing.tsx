import type { ReactNode } from "react";
import type { List, Product } from "@ecom/sdk/types";
import { Button, ButtonLink, EmptyState, Field } from "@/components/ui";
import type { Messages } from "@/i18n";
import { listingHref, type ListingParams } from "@/lib/utils/listing";
import { ProductGrid } from "./product-grid";

interface Props {
  title: string;
  page: List<Product>;
  params: ListingParams;
  path: string;
  base: string;
  locale: string;
  t: Messages;
  empty: readonly string[];
  hidden?: boolean;
  pathFor?: (slug: string) => string;
  priceFilter?: boolean;
  children?: ReactNode;
}

export function ProductListing({ title, page, params, path, base, locale, t, empty, hidden, pathFor, priceFilter, children }: Props) {
  const next = page.meta.next_cursor;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1>{title}</h1>
        {page.meta.total_count !== undefined && page.data.length > 0 && (
          <p className="text-label text-muted">{t.listing.count(page.meta.total_count)}</p>
        )}
        {children}
      </div>
      <form key={params.q ?? ""} action={path} role="search" className="flex max-w-xl items-end gap-2">
        <div className="min-w-0 flex-1">
          <Field id="q" name="q" type="search" label={t.listing.search} defaultValue={params.q} maxLength={100} />
        </div>
        <Button type="submit">{t.listing.submit}</Button>
      </form>
      {priceFilter && !hidden && (
        <form action={path} className="flex max-w-xl flex-wrap items-end gap-2">
          {params.q && <input type="hidden" name="q" value={params.q} />}
          <Field id="price_min" name="price_min" label={t.b2b.priceMin} defaultValue={params.priceMin} />
          <Field id="price_max" name="price_max" label={t.b2b.priceMax} defaultValue={params.priceMax} />
          <Button type="submit">{t.b2b.applyPrice}</Button>
        </form>
      )}
      {page.data.length ? (
        <ProductGrid products={page.data} base={base} locale={locale} t={t} hidden={hidden} pathFor={pathFor} />
      ) : params.q ? (
        <EmptyState copy={t.empty.search} action={<ButtonLink href={path}>{t.listing.clear}</ButtonLink>} />
      ) : (
        <EmptyState copy={empty} />
      )}
      {(next || params.cursor) && (
        <nav className="flex justify-center gap-2">
          {params.cursor && <ButtonLink href={listingHref(path, { q: params.q })}>{t.listing.first}</ButtonLink>}
          {next && <ButtonLink href={listingHref(path, { q: params.q, cursor: next })}>{t.listing.next}</ButtonLink>}
        </nav>
      )}
    </div>
  );
}
