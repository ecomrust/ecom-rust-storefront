import { ProductListing } from "@/components/products/product-listing";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { listProducts } from "@/lib/data/catalog";
import { parseListingParams } from "@/lib/utils/listing";

export const metadata = { title: "Products" };

export default async function Products({
  params,
  searchParams,
}: {
  params: RegionParams;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { base, locale } = await routeParams(params);
  const t = messagesFor(locale);
  const query = parseListingParams(await searchParams);
  const page = await listProducts(query);
  return (
    <ProductListing
      title={t.listing.title}
      page={page}
      params={query}
      path={`${base}/products`}
      base={base}
      locale={locale}
      t={t}
      empty={t.empty.catalog}
    />
  );
}
