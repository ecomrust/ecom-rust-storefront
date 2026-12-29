import type { Metadata } from "next";
import { ProductListing } from "@/components/products/product-listing";
import { messagesFor } from "@/i18n";
import { routeParams, type Region } from "@/i18n/routing";
import { getCategory, listProducts, pathSegment } from "@/lib/data/catalog";
import { parseListingParams } from "@/lib/utils/listing";
import { categoryPath } from "@/lib/utils/paths";

type Params = Promise<Region & { path: string[] }>;

const load = async (params: Params) => getCategory((await params).path.map(pathSegment).join("/"));

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return { title: (await load(params)).name };
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { base, locale } = await routeParams(params);
  const t = messagesFor(locale);
  const query = parseListingParams(await searchParams);
  const category = await load(params);
  const page = await listProducts(query, category.id);
  return (
    <ProductListing
      title={category.name}
      page={page}
      params={query}
      path={`${base}${categoryPath(category.permalink)}`}
      base={base}
      locale={locale}
      t={t}
      empty={t.empty.category}
    />
  );
}
