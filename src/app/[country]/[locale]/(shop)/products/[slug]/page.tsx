import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ProductDetails } from "@/components/products/product-details";
import { routeParams, type Region } from "@/i18n/routing";
import { getProduct, pathSegment, taxInclusive } from "@/lib/data/catalog";
import { productPath } from "@/lib/utils/paths";

type Params = Promise<Region & { slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const product = await getProduct(pathSegment((await params).slug));
  return { title: product.name, description: product.description?.slice(0, 160) };
}

export default async function ProductPage({ params, searchParams }: { params: Params; searchParams: Promise<{ variant?: string | string[] }> }) {
  const { base, slug } = await routeParams(params);
  const key = pathSegment(slug);
  const product = await getProduct(key);
  const { variant } = await searchParams;
  const variantId = typeof variant === "string" ? variant : undefined;
  if (product.slug !== key) redirect(`${base}${productPath(product.slug)}${variantId ? `?variant=${encodeURIComponent(variantId)}` : ""}`);
  return <ProductDetails key={product.id} product={product} variantId={variantId} inclusive={await taxInclusive()} />;
}
