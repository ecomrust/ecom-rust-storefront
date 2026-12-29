import type { Metadata } from "next";
import { ProductGrid } from "@/components/products/product-grid";
import { ButtonLink, EmptyState } from "@/components/ui";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { getStore, listProducts, storeName } from "@/lib/data/catalog";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await storeName()) ?? "Storefront" };
}

export default async function Home({ params }: { params: RegionParams }) {
  const { base, locale } = await routeParams(params);
  const t = messagesFor(locale);
  const [store, page] = await Promise.all([getStore(), listProducts({})]);
  const products = page.data.slice(0, 12);
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col items-start gap-4 rounded-lg border border-border bg-surface p-6 md:p-12">
        <h1>{store.name}</h1>
        <p className="text-muted">{t.home.intro}</p>
        <ButtonLink href={`${base}/products`}>{t.home.browse}</ButtonLink>
      </section>
      {products.length ? (
        <section aria-label={t.home.featured} className="flex flex-col gap-4">
          <p className="text-label font-semibold text-muted">{t.home.featured}</p>
          <ProductGrid products={products} base={base} locale={locale} t={t} />
        </section>
      ) : (
        <EmptyState copy={t.empty.home} />
      )}
    </div>
  );
}
