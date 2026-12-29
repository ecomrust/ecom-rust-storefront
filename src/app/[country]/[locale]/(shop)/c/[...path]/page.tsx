import type { Metadata } from "next";
import { ProductListing } from "@/components/products/product-listing";
import { messagesFor } from "@/i18n";
import { routeParams, type Region } from "@/i18n/routing";
import { ButtonLink } from "@/components/ui";
import { getCategory, listCategories, listProducts, pathSegment } from "@/lib/data/catalog";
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
  const [page, categories] = await Promise.all([listProducts(query, category.id), listCategories()]);
  const children = categories.filter((c) => c.parent_id === category.id);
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
    >
      {children.length > 0 && (
        <nav className="mt-2 flex flex-wrap gap-2">
          {children.map((child) => (
            <ButtonLink key={child.id} href={`${base}${categoryPath(child.permalink)}`}>
              {child.name}
            </ButtonLink>
          ))}
        </nav>
      )}
    </ProductListing>
  );
}
