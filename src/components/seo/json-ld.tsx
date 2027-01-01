export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replaceAll("<", "\\u003c") }}
    />
  );
}

export function productLd(product: { name: string; description?: string | null; price?: { amount: string; currency: string } | null }, hidden: boolean) {
  const data: Record<string, unknown> = { "@context": "https://schema.org", "@type": "Product", name: product.name };
  if (product.description) data.description = product.description;
  if (!hidden && product.price) {
    data.offers = { "@type": "Offer", price: product.price.amount, priceCurrency: product.price.currency };
  }
  return data;
}
