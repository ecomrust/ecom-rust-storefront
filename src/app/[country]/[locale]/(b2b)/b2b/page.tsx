import { JsonLd, productLd } from "@/components/seo/json-ld";
import { ProductListing } from "@/components/products/product-listing";
import { Banner } from "@/components/ui";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { resolveB2BAccess } from "@/lib/b2b/access";
import { listProducts } from "@/lib/data/catalog";
import { parseListingParams } from "@/lib/utils/listing";

export const metadata = { title: "Trade", robots: { index: false } };

export default async function B2BHome({
  params,
  searchParams,
}: {
  params: RegionParams;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { base, locale } = await routeParams(params);
  const t = messagesFor(locale);
  const access = await resolveB2BAccess();
  if (access.kind === "guest" && access.wall) {
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <h1>{t.b2b.signIn}</h1>
        <p>{t.b2b.hidden}</p>
        <a href={`${base}/b2b/sign-in`} className="underline">
          {t.nav.signIn}
        </a>
      </div>
    );
  }
  if (access.kind === "pending") {
    return (
      <div className="flex flex-col gap-4">
        <h1>{t.b2b.title}</h1>
        <Banner>{t.b2b.pending}</Banner>
      </div>
    );
  }
  const hidden = access.kind === "guest" ? access.hidden : access.kind === "member" ? access.hidden : false;
  const query = parseListingParams(await searchParams, hidden);
  const companyId = access.kind === "member" ? access.companyId : undefined;
  const page = await listProducts(query, undefined, "b2b", companyId);
  return (
    <div className="flex flex-col gap-6">
      {hidden && <Banner>{t.b2b.hidden}</Banner>}
      {page.data[0] && <JsonLd data={productLd(page.data[0], hidden)} />}
      <ProductListing
        title={t.b2b.title}
        page={page}
        params={query}
        path={`${base}/b2b`}
        base={base}
        locale={locale}
        t={t}
        empty={t.empty.catalog}
        hidden={hidden}
        priceFilter
        pathFor={(slug) => `/b2b/products/${encodeURIComponent(slug)}`}
      />
    </div>
  );
}
