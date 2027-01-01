import { redirect } from "next/navigation";
import { ProductDetails } from "@/components/products/product-details";
import { JsonLd, productLd } from "@/components/seo/json-ld";
import { routeParams, type Region } from "@/i18n/routing";
import { quoteBreaks, resolveB2BAccess } from "@/lib/b2b/access";
import { getProduct, pathSegment, taxInclusive } from "@/lib/data/catalog";

type Params = Promise<Region & { slug: string }>;

export default async function B2BProduct({ params, searchParams }: { params: Params; searchParams: Promise<{ variant?: string | string[] }> }) {
  const { base, slug } = await routeParams(params);
  const access = await resolveB2BAccess();
  if (access.kind === "guest" && access.wall) redirect(`${base}/b2b/sign-in`);
  if (access.kind === "pending" || access.kind === "off") redirect(`${base}/b2b`);
  const key = pathSegment(slug);
  const companyId = access.kind === "member" ? access.companyId : undefined;
  const product = await getProduct(key, "b2b", companyId);
  const { variant } = await searchParams;
  const variantId = typeof variant === "string" ? variant : undefined;
  if (product.slug !== key) redirect(`${base}/b2b/products/${encodeURIComponent(product.slug)}`);
  const hidden = access.kind === "guest" ? true : access.hidden || product.price == null;
  const quote =
    !hidden && product.default_variant_id
      ? await quoteBreaks(variantId ?? product.default_variant_id, companyId).catch(() => ({ minimum: 1, breaks: [] }))
      : { minimum: 1, breaks: [] };
  return (
    <>
      <JsonLd data={productLd(product, hidden)} />
      <ProductDetails
        key={product.id}
        product={product}
        variantId={variantId}
        inclusive={await taxInclusive()}
        hidden={hidden}
        signInHref={`${base}/b2b/sign-in`}
        breaks={quote.breaks}
        minimum={quote.minimum}
      />
    </>
  );
}
